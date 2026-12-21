/**
 * WorkoutBuilder — the single manual route for building a workout or a plan
 * day: exercise picker -> configuration (sets/reps/time/order/name) ->
 * destination ("Start now" / "Save" / "Add to current" / "Save day").
 *
 * All entry points (home start sheet, templates, body map, repeat, edit,
 * program days) call openWorkoutBuilder() with a context instead of keeping
 * their own picker/editor UI.
 */
import { API } from '../api.js';
import { Components } from '../components.js';
import { TEMP_EXERCISE_ID_BASE, TEMP_SET_ID_BASE, LOCAL_SESSION_PLACEHOLDER, OFFLINE_START_MESSAGE } from './constants.js';
import { ExercisePicker } from './exercisePicker.js';
import { ExerciseCatalogStore } from './exerciseCatalogStore.js';

let workoutBuilderHost = null;

export function setWorkoutBuilderHost(host) {
    workoutBuilderHost = host;
}

export const WorkoutBuilder = {
    open(app, options = {}) {
        if (!workoutBuilderHost) {
            throw new Error('WorkoutBuilder host is not initialised');
        }
        return workoutBuilderHost.openWorkoutBuilder(app, options);
    },
};

const SELECTABLE_CONTEXTS = new Set(['create', 'edit-template', 'program-day', 'add-to-active', 'repeat', 'from-last']);

function isOnline(app) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
    return true;
}

function toInt(value, fallback) {
    const parsed = parseInt(value, 10);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function toFloatOrNull(value) {
    if (value === null || value === undefined || value === '') return null;
    const parsed = parseFloat(String(value).replace(',', '.'));
    return Number.isFinite(parsed) ? parsed : null;
}

function isCardioType(type) {
    return (type || 'weight_reps') !== 'weight_reps';
}

export const builderMethods = {
    closeBuildModal() {
        const m = document.getElementById('build-modal');
        if (m) m.remove();
        const dm = document.getElementById('builder-destination-sheet');
        if (dm) dm.remove();
        document.body.style.overflow = '';
    },

    openBuildShell() {
        this.closeBuildModal();
        const html = `
            <div id="build-modal" class="fixed inset-0 z-50 flex items-end justify-center min-h-screen p-0 sm:p-4 modal-backdrop pointer-events-auto">
                <div id="bw-sheet"
                     class="w-full max-w-lg h-[100dvh] sm:h-[90vh] flex flex-col rounded-t-2xl sm:rounded-3xl bg-white dark:bg-zinc-900 border-t border-zinc-200 dark:border-white/10 shadow-2xl pt-safe-top"
                     role="dialog" aria-modal="true" aria-label="Настройка тренировки"></div>
            </div>
        `;
        const host = document.getElementById('modals') || document.body;
        const wrapper = document.createElement('div');
        wrapper.innerHTML = html;
        const root = wrapper.firstElementChild;
        host.appendChild(root);
        document.body.style.overflow = 'hidden';
        root.addEventListener('click', (e) => {
            if (e.target === root) this.closeBuildModal();
        });
    },

    // ------------------------------------------------------------------
    // Draft helpers
    // ------------------------------------------------------------------
    buildDraftExerciseFromCatalog(ex, overrides = {}) {
        const exerciseType = overrides.exerciseType || ex.exercise_type || 'weight_reps';
        const cardio = isCardioType(exerciseType);
        return {
            catalogId: ex.id != null && Number.isFinite(Number(ex.id)) ? Number(ex.id) : null,
            name: ex.name,
            exerciseType,
            equipment: ex.equipment ?? null,
            muscleGroup: ex.muscle_group ?? null,
            targetSets: overrides.targetSets ?? Math.max(1, toInt(overrides.sets, cardio ? 1 : 3)),
            targetReps: cardio ? null : Math.max(1, toInt(overrides.targetReps ?? overrides.reps, 10)),
            targetWeightKg: null,
            targetDurationSeconds: cardio
                ? (overrides.targetDurationSeconds ?? (overrides.durationSeconds ?? 600))
                : null,
            targetDistanceM: exerciseType === 'duration_distance'
                ? (overrides.targetDistanceM ?? overrides.distanceM ?? null)
                : null,
            restSeconds: cardio ? 0 : Math.max(0, toInt(overrides.restSeconds, 90)),
            supersetGroup: overrides.supersetGroup ?? null,
            muscleTargets: Array.isArray(ex.muscle_targets) ? ex.muscle_targets : [],
            notes: overrides.notes ?? null,
        };
    },

    buildDraftExerciseFromTemplateExercise(te, catalogRow = null) {
        const exerciseType = te.exercise_type || catalogRow?.exercise_type || 'weight_reps';
        const cardio = isCardioType(exerciseType);
        return {
            catalogId: te.catalog_id ?? catalogRow?.id ?? null,
            name: te.name,
            exerciseType,
            equipment: catalogRow?.equipment ?? te.equipment ?? null,
            muscleGroup: catalogRow?.muscle_group ?? null,
            targetSets: Math.max(1, toInt(te.target_sets, cardio ? 1 : 3)),
            targetReps: cardio ? null : Math.max(1, toInt(te.target_reps, 10)),
            targetWeightKg: null,
            targetDurationSeconds: cardio ? (te.target_duration_seconds ?? 600) : null,
            targetDistanceM: exerciseType === 'duration_distance' ? (te.target_distance_m ?? null) : null,
            restSeconds: cardio ? 0 : Math.max(0, toInt(te.rest_seconds, 90)),
            supersetGroup: te.superset_group ?? null,
            muscleTargets: Array.isArray(catalogRow?.muscle_targets) ? catalogRow.muscle_targets : [],
            notes: te.notes ?? null,
        };
    },

    buildDraftExerciseFromSessionExercise(ex, catalogRow = null) {
        const exerciseType = ex.exercise_type || catalogRow?.exercise_type || 'weight_reps';
        const cardio = isCardioType(exerciseType);
        const sets = [...(ex.sets || [])].sort((a, b) => (a.set_number || 0) - (b.set_number || 0));
        const reference = sets.find((set) => set.is_completed && (
            set.weight_kg > 0 || set.reps > 0 || set.duration_seconds > 0 || set.distance_m > 0
        )) || sets[0] || null;
        const targetSets = Math.max(1, sets.length || (cardio ? 1 : 3));
        return {
            catalogId: ex.catalog_id ?? catalogRow?.id ?? null,
            name: ex.name,
            exerciseType,
            equipment: ex.equipment ?? catalogRow?.equipment ?? null,
            muscleGroup: catalogRow?.muscle_group ?? null,
            targetSets,
            targetReps: cardio ? null : Math.max(1, toInt(reference?.reps ?? ex.target_reps, 10)),
            targetWeightKg: null,
            targetDurationSeconds: cardio
                ? (reference?.duration_seconds ?? ex.target_duration_seconds ?? 600)
                : null,
            targetDistanceM: exerciseType === 'duration_distance'
                ? (reference?.distance_m ?? ex.target_distance_m ?? null)
                : null,
            restSeconds: cardio ? 0 : Math.max(0, toInt(ex.rest_seconds ?? reference?.rest_seconds, 90)),
            supersetGroup: ex.superset_group ?? null,
            muscleTargets: Array.isArray(ex.muscle_targets)
                ? ex.muscle_targets
                : (Array.isArray(catalogRow?.muscle_targets) ? catalogRow.muscle_targets : []),
            notes: ex.notes ?? null,
        };
    },

    catalogRowForDraftExercise(draftEx, catalog) {
        if (!draftEx) return null;
        if (draftEx.catalogId != null) {
            const byId = (catalog || []).find((item) => Number(item.id) === Number(draftEx.catalogId));
            if (byId) return byId;
        }
        const key = String(draftEx.name || '').trim().toLowerCase();
        return (catalog || []).find((item) => String(item.name || '').trim().toLowerCase() === key) || null;
    },

    draftToTemplateExercises(draft) {
        return (draft.exercises || []).map((ex, i) => {
            const cardio = isCardioType(ex.exerciseType);
            return {
                name: ex.name,
                catalog_id: ex.catalogId ?? null,
                order: i,
                target_sets: Math.max(1, toInt(ex.targetSets, cardio ? 1 : 3)),
                target_reps: cardio ? null : Math.max(1, toInt(ex.targetReps, 10)),
                target_weight_kg: null,
                target_duration_seconds: cardio && Number(ex.targetDurationSeconds) > 0
                    ? Math.round(Number(ex.targetDurationSeconds))
                    : null,
                target_distance_m: ex.exerciseType === 'duration_distance' && Number(ex.targetDistanceM) > 0
                    ? Math.round(Number(ex.targetDistanceM))
                    : null,
                exercise_type: ex.exerciseType || 'weight_reps',
                rest_seconds: cardio ? 0 : Math.max(0, toInt(ex.restSeconds, 90)),
                superset_group: cardio ? null : (ex.supersetGroup || null),
                notes: ex.notes ?? null,
            };
        });
    },

    buildWorkoutSessionPayloadFromDraft(draft) {
        return {
            name: String(draft.name || 'Тренировка').trim() || 'Тренировка',
            exercises: (draft.exercises || []).map((ex, index) => {
                const cardio = isCardioType(ex.exerciseType);
                const setCount = Math.max(1, toInt(ex.targetSets, cardio ? 1 : 3));
                const sets = Array.from({ length: setCount }, (_, i) => ({
                    set_number: i + 1,
                    weight_kg: null,
                    reps: cardio ? null : Math.max(1, toInt(ex.targetReps, 10)),
                    rest_seconds: cardio ? 0 : Math.max(0, toInt(ex.restSeconds, 90)),
                    duration_seconds: cardio && Number(ex.targetDurationSeconds) > 0
                        ? Math.round(Number(ex.targetDurationSeconds))
                        : null,
                    distance_m: ex.exerciseType === 'duration_distance' && Number(ex.targetDistanceM) > 0
                        ? Math.round(Number(ex.targetDistanceM))
                        : null,
                    is_completed: false,
                }));
                return {
                    name: ex.name,
                    catalog_id: ex.catalogId ?? null,
                    order: index,
                    notes: ex.notes ?? null,
                    exercise_type: ex.exerciseType || 'weight_reps',
                    equipment: ex.equipment ?? null,
                    rest_seconds: cardio ? null : Math.max(0, toInt(ex.restSeconds, 90)),
                    superset_group: cardio ? null : (ex.supersetGroup || null),
                    sets,
                };
            }),
        };
    },

    buildLocalExerciseFromDraft(draftEx, { order = 0, tempId = null } = {}) {
        const exerciseId = tempId ?? (TEMP_EXERCISE_ID_BASE - Math.floor(Math.random() * 100000));
        const exerciseType = draftEx.exerciseType || 'weight_reps';
        const cardio = isCardioType(exerciseType);
        const setCount = Math.max(1, toInt(draftEx.targetSets, cardio ? 1 : 3));
        return {
            id: exerciseId,
            catalog_id: draftEx.catalogId != null ? Number(draftEx.catalogId) : null,
            name: draftEx.name,
            order,
            notes: draftEx.notes ?? (draftEx.muscleGroup ? `${draftEx.muscleGroup} / ${draftEx.equipment || ''}` : null),
            exercise_type: exerciseType,
            equipment: draftEx.equipment ?? null,
            muscle_targets: Array.isArray(draftEx.muscleTargets) ? draftEx.muscleTargets : [],
            rest_seconds: cardio ? null : Math.max(0, toInt(draftEx.restSeconds, 90)),
            superset_group: cardio ? null : (draftEx.supersetGroup || null),
            sets: Array.from({ length: setCount }, (_, i) => {
                const baseId = TEMP_SET_ID_BASE - exerciseId * 10 - i;
                return cardio ? {
                    id: baseId,
                    exercise_id: exerciseId,
                    set_number: i + 1,
                    weight_kg: null,
                    reps: null,
                    duration_seconds: Number(draftEx.targetDurationSeconds) > 0
                        ? Math.round(Number(draftEx.targetDurationSeconds))
                        : null,
                    distance_m: exerciseType === 'duration_distance' && Number(draftEx.targetDistanceM) > 0
                        ? Math.round(Number(draftEx.targetDistanceM))
                        : null,
                    rest_seconds: null,
                    is_completed: false,
                } : {
                    id: baseId,
                    exercise_id: exerciseId,
                    set_number: i + 1,
                    weight_kg: 0,
                    reps: Math.max(1, toInt(draftEx.targetReps, 10)),
                    rest_seconds: Math.max(0, toInt(draftEx.restSeconds, 90)),
                    is_completed: false,
                };
            }),
        };
    },

    // ------------------------------------------------------------------
    // Entry point
    // ------------------------------------------------------------------
    async openWorkoutBuilder(app, options = {}) {
        this.app = app;
        const context = SELECTABLE_CONTEXTS.has(options.context) ? options.context : 'create';
        const token = app.state.tokens.access;
        this.closeBuildModal();

        let catalog = [];
        let meta = {};
        try {
            const result = await this.fetchExerciseCatalog(token);
            meta = result?.meta || {};
            catalog = Array.isArray(result?.exercises) ? result.exercises : [];
        } catch (error) {
            console.warn('[WorkoutBuilder] Catalog load failed, continuing without it:', error);
        }
        const catalogById = new Map((catalog || []).map((item) => [Number(item.id), item]));
        const catalogByName = new Map((catalog || []).map((item) => [String(item.name || '').trim().toLowerCase(), item]));

        let activeSessionRef = options.activeSession || null;
        if (!activeSessionRef && ['create', 'add-to-active'].includes(context)) {
            activeSessionRef = this.getActiveLocalSession();
            if (!activeSessionRef && isOnline(app)) {
                try {
                    const active = await API.get('/workouts/sessions/active', token);
                    if (active && active.id && (active.status === 'active' || !active.status)) {
                        activeSessionRef = active;
                    }
                } catch (error) {
                    /* offline or transient: proceed as a new workout */
                }
            }
        }

        const draft = {
            context,
            originalContext: context,
            name: options.name || '',
            programId: options.programId ?? null,
            templateId: options.template?.id ?? options.templateId ?? null,
            sessionKey: options.sessionKey ?? (activeSessionRef ? (activeSessionRef.isLocal ? activeSessionRef.key : activeSessionRef.id) : null),
            template: options.template || null,
            dayIndex: options.dayIndex ?? null,
            programDayName: options.dayName || '',
            exercises: [],
        };

        if (context === 'edit-template') {
            const template = options.template;
            if (!template) return;
            draft.template = template;
            draft.templateId = template.id;
            draft.name = options.name || template.name || 'Моя тренировка';
            draft.exercises = (template.exercises || []).map((te) => {
                const row = te.catalog_id != null
                    ? catalogById.get(Number(te.catalog_id))
                    : catalogByName.get(String(te.name || '').trim().toLowerCase());
                return this.buildDraftExerciseFromTemplateExercise(te, row || null);
            });
            return this.renderConfigurationScreen(app, draft, { ...options, activeSessionRef });
        }

        if (context === 'repeat' || context === 'from-last') {
            const source = options.sourceSession;
            if (!source || !(source.exercises || []).length) {
                app.showToast('В этой тренировке нет упражнений', 'info');
                return;
            }
            draft.name = options.name || source.name || 'Тренировка';
            draft.exercises = (source.exercises || []).map((ex) => {
                const row = ex.catalog_id != null
                    ? catalogById.get(Number(ex.catalog_id))
                    : catalogByName.get(String(ex.name || '').trim().toLowerCase());
                return this.buildDraftExerciseFromSessionExercise(ex, row || null);
            });
            return this.renderConfigurationScreen(app, draft, { ...options, activeSessionRef });
        }

        if (context === 'program-day') {
            const template = options.template || null;
            if (template) {
                draft.name = options.name || template.name || 'День плана';
                draft.dayIndex = template.program_day_index ?? draft.dayIndex ?? 0;
                draft.exercises = (template.exercises || []).map((te) => {
                    const row = te.catalog_id != null
                        ? catalogById.get(Number(te.catalog_id))
                        : catalogByName.get(String(te.name || '').trim().toLowerCase());
                    return this.buildDraftExerciseFromTemplateExercise(te, row || null);
                });
            } else {
                draft.name = options.name || options.dayName || `День ${(Number(draft.dayIndex) || 0) + 1}`;
            }
            if (!draft.exercises.length) {
                if (Array.isArray(options.preSelected) && options.preSelected.length) {
                    draft.exercises = this.draftExercisesFromCatalogRows(options.preSelected, catalog, catalogById, catalogByName);
                } else {
                    let allowedEquipment = options.allowedEquipment || null;
                    if (!allowedEquipment && isOnline(app)) {
                        try {
                            const prefs = await API.get('/workouts/preferences', token);
                            if (prefs?.preferences?.available_equipment?.length) {
                                allowedEquipment = prefs.preferences.available_equipment;
                            }
                        } catch (error) { /* ignore */ }
                    }
                    const picked = await ExercisePicker.open({
                        app,
                        token,
                        multi: true,
                        title: options.pickerTitle || 'Упражнения для дня',
                        selectButtonText: 'Настроить',
                        allowedEquipment,
                    });
                    if (!picked || !picked.length) return;
                    draft.exercises = this.draftExercisesFromCatalogRows(picked, catalog, catalogById, catalogByName);
                }
            }
            return this.renderConfigurationScreen(app, draft, { ...options, activeSessionRef });
        }

        // create / add-to-active: use pre-selected rows when provided, else pick.
        if (Array.isArray(options.preSelected) && options.preSelected.length) {
            draft.exercises = this.draftExercisesFromCatalogRows(options.preSelected, catalog, catalogById, catalogByName);
        } else {
            const picked = await ExercisePicker.open({
                app,
                token,
                multi: true,
                preSelected: options.preSelected || [],
                initialTarget: options.initialTarget || null,
                title: options.pickerTitle || (context === 'add-to-active' ? 'Добавить упражнение' : 'Собрать тренировку'),
                selectButtonText: 'Настроить',
                allowedEquipment: options.allowedEquipment || null,
            });
            if (!picked || !picked.length) return;
            draft.exercises = this.draftExercisesFromCatalogRows(picked, catalog, catalogById, catalogByName);
        }
        if (!draft.name) {
            draft.name = context === 'add-to-active' ? 'Тренировка' : 'Моя тренировка';
        }
        return this.renderConfigurationScreen(app, draft, { ...options, activeSessionRef });
    },

    draftExercisesFromCatalogRows(rows, catalog = [], catalogById = new Map(), catalogByName = new Map()) {
        const items = Array.isArray(rows) ? rows : [];
        return items.filter(Boolean).map((row) => {
            let ex = row;
            if (typeof row === 'number' || typeof row === 'string') {
                ex = catalogById.get(Number(row))
                    || catalog.find((item) => String(item.id) === String(row))
                    || null;
            }
            if (!ex) return null;
            if (!ex.name) {
                const resolved = catalogById.get(Number(ex.id));
                if (resolved) ex = resolved;
            }
            return this.buildDraftExerciseFromCatalog(ex);
        }).filter(Boolean);
    },

    // Backwards-compatible alias for call sites that still call showBuildWorkout.
    async showBuildWorkout(app, options = {}) {
        return this.openWorkoutBuilder(app, { context: 'create', ...options });
    },

    // ------------------------------------------------------------------
    // Configuration screen
    // ------------------------------------------------------------------
    renderConfigurationScreen(app, draft, options = {}) {
        this.openBuildShell();
        const sheet = document.getElementById('bw-sheet');
        if (!sheet) return;
        const activeSession = options.activeSessionRef || null;
        const hasActive = Boolean(activeSession);
        const context = draft.context;
        const offline = !isOnline(app);

        const isAddToCurrent = context === 'add-to-active' || (context === 'create' && hasActive);
        const showSave = ['create', 'repeat', 'from-last', 'program-day', 'edit-template'].includes(context);

        const renderHtml = () => {
            const headerTitle = context === 'edit-template'
                ? 'Редактировать шаблон'
                : context === 'program-day'
                    ? (draft.templateId ? 'Редактировать день плана' : 'Собрать день плана')
                    : 'Настройка упражнений и порядка';
            const headerSubtitle = context === 'edit-template'
                ? 'Шаблон'
                : context === 'program-day'
                    ? 'День плана'
                    : 'Тренировка';
            const cards = draft.exercises.map((ex, i) => {
                const cardio = isCardioType(ex.exerciseType);
                const hasDistance = ex.exerciseType === 'duration_distance';
                const durationMinutes = Number(ex.targetDurationSeconds) > 0
                    ? Number((Number(ex.targetDurationSeconds) / 60).toFixed(2))
                    : '';
                const distanceKm = Number(ex.targetDistanceM) > 0
                    ? Number((Number(ex.targetDistanceM) / 1000).toFixed(2))
                    : '';
                return `
                    <div class="glass p-3.5 rounded-2xl flex items-center justify-between gap-3" data-draft-index="${i}">
                        <div class="flex-1 min-w-0">
                            <div class="flex items-center justify-between gap-2 mb-2">
                                <h4 class="font-bold truncate text-sm">${this.escapeHtml(ex.name)}</h4>
                                <button type="button" data-builder-action="remove-exercise" data-index="${i}"
                                        class="w-7 h-7 rounded-lg bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400 text-xs flex-shrink-0"
                                        aria-label="Убрать упражнение">✕</button>
                            </div>
                            <div class="grid ${cardio && hasDistance ? 'grid-cols-3' : (cardio ? 'grid-cols-2' : 'grid-cols-3')} gap-2">
                                <div>
                                    <label class="text-[10px] uppercase tracking-wider text-surface-500 font-semibold">Подходы</label>
                                    <input type="number" inputmode="numeric" min="1" max="10" value="${ex.targetSets}" class="w-full px-2.5 py-2 text-sm glass-input rounded-xl cfg-sets">
                                </div>
                                ${cardio ? `
                                <div>
                                    <label class="text-[10px] uppercase tracking-wider text-surface-500 font-semibold">Время, мин</label>
                                    <input type="number" inputmode="decimal" step="0.5" min="0" value="${durationMinutes}" class="w-full px-2.5 py-2 text-sm glass-input rounded-xl cfg-duration">
                                </div>
                                ${hasDistance ? `
                                <div>
                                    <label class="text-[10px] uppercase tracking-wider text-surface-500 font-semibold">Дистанция, км</label>
                                    <input type="number" inputmode="decimal" step="0.01" min="0" value="${distanceKm}" class="w-full px-2.5 py-2 text-sm glass-input rounded-xl cfg-distance">
                                </div>` : ''}` : `
                                <div>
                                    <label class="text-[10px] uppercase tracking-wider text-surface-500 font-semibold">Повт.</label>
                                    <input type="number" inputmode="numeric" min="1" max="50" value="${ex.targetReps}" class="w-full px-2.5 py-2 text-sm glass-input rounded-xl cfg-reps">
                                </div>
                                <div>
                                    <label class="text-[10px] uppercase tracking-wider text-surface-500 font-semibold">Отдых, с</label>
                                    <input type="number" inputmode="numeric" min="0" max="300" value="${ex.restSeconds}" class="w-full px-2.5 py-2 text-sm glass-input rounded-xl cfg-rest">
                                </div>`}
                            </div>
                        </div>
                        <div class="flex flex-col gap-1.5 flex-shrink-0">
                            <button type="button" data-builder-action="move-up" data-index="${i}" aria-label="Выше" class="px-3 py-2 glass rounded-xl text-sm font-bold hover:bg-surface-300 dark:hover:bg-white/10 transition-colors">▲</button>
                            <button type="button" data-builder-action="move-down" data-index="${i}" aria-label="Ниже" class="px-3 py-2 glass rounded-xl text-sm font-bold hover:bg-surface-300 dark:hover:bg-white/10 transition-colors">▼</button>
                        </div>
                    </div>
                `;
            }).join('');

            const saveDisabled = offline;
            const footerButtons = [];
            if (isAddToCurrent) {
                footerButtons.push(`<button type="button" data-builder-action="add-active" class="flex-1 py-3 bg-lime-500 text-zinc-950 font-bold text-sm rounded-2xl shadow-md btn-press">Добавить в тренировку</button>`);
                if (showSave) {
                    footerButtons.push(`<button type="button" data-builder-action="save" ${saveDisabled ? 'disabled' : ''} class="flex-1 py-3 glass rounded-2xl text-sm font-semibold ${saveDisabled ? 'opacity-40' : ''}">Сохранить</button>`);
                }
            } else if (context === 'edit-template') {
                footerButtons.push(`<button type="button" data-builder-action="save-edit" class="flex-1 py-3 bg-lime-500 text-zinc-950 font-bold text-sm rounded-2xl shadow-md btn-press">Сохранить изменения</button>`);
                footerButtons.push(`<button type="button" data-builder-action="save-edit-start" ${offline ? '' : ''} class="flex-1 py-3 glass rounded-2xl text-sm font-semibold">Сохранить и начать</button>`);
            } else if (context === 'program-day') {
                footerButtons.push(`<button type="button" data-builder-action="save-day" ${saveDisabled ? 'disabled' : ''} class="flex-1 py-3 bg-lime-500 text-zinc-950 font-bold text-sm rounded-2xl shadow-md btn-press ${saveDisabled ? 'opacity-40' : ''}">Сохранить день</button>`);
                footerButtons.push(`<button type="button" data-builder-action="save-day-next" ${saveDisabled ? 'disabled' : ''} class="flex-1 py-3 glass rounded-2xl text-sm font-semibold ${saveDisabled ? 'opacity-40' : ''}">+ Следующий день</button>`);
                if (draft.templateId) {
                    footerButtons.push(`<button type="button" data-builder-action="delete-day" class="py-3 px-4 glass rounded-2xl text-sm font-semibold text-red-600 dark:text-red-400">Удалить</button>`);
                }
            } else {
                footerButtons.push(`<button type="button" data-builder-action="start-now" class="flex-1 py-3 bg-lime-500 text-zinc-950 font-bold text-sm rounded-2xl shadow-md btn-press">Начать сейчас</button>`);
                footerButtons.push(`<button type="button" data-builder-action="save" ${saveDisabled ? 'disabled' : ''} title="${saveDisabled ? 'Для сохранения нужно подключение' : ''}" class="flex-1 py-3 glass rounded-2xl text-sm font-semibold ${saveDisabled ? 'opacity-40' : ''}">${context === 'repeat' || context === 'from-last' ? 'Сохранить как шаблон' : 'Сохранить'}</button>`);
            }

            sheet.innerHTML = `
                <div class="w-12 h-1 bg-zinc-300 dark:bg-zinc-700 rounded-full mx-auto mt-2 mb-1 flex-shrink-0"></div>
                <div class="px-4 pb-2 flex justify-between items-start gap-3 flex-shrink-0">
                    <div class="min-w-0">
                        <div class="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold">${headerSubtitle}</div>
                        <h3 class="text-base font-bold truncate">${headerTitle}</h3>
                    </div>
                    <button type="button" data-action="close-build-workout" class="w-8 h-8 rounded-xl bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400 text-sm flex-shrink-0">✕</button>
                </div>
                ${hasActive && context !== 'program-day' && context !== 'edit-template' ? `
                    <div class="mx-4 mb-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300">
                        Идёт тренировка: ${this.escapeHtml(activeSession.name || 'Без названия')}. Новую начать нельзя — можно добавить упражнения в текущую или сохранить.
                    </div>
                ` : ''}
                ${offline && showSave ? `
                    <div class="mx-4 mb-2 rounded-xl border border-zinc-200 dark:border-white/10 px-3 py-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                        Для сохранения нужно подключение. «Начать сейчас» работает офлайн.
                    </div>
                ` : ''}
                <div class="px-4 pb-2 flex-shrink-0">
                    <label class="text-[10px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold" for="bw-draft-name">Название тренировки</label>
                    <input id="bw-draft-name" type="text" maxlength="120" value="${this.escapeHtml(draft.name || '')}"
                           placeholder="Например: Тренировка A"
                           class="mt-1 w-full px-3 py-2.5 text-sm glass-input rounded-xl font-medium">
                </div>
                <div class="flex-1 min-h-0 overflow-y-auto px-4 py-2 space-y-2" id="builder-config-list">
                    ${cards || `
                        <div class="rounded-2xl border border-dashed border-zinc-200 dark:border-white/10 p-5 text-center">
                            <p class="text-sm font-semibold">Пока нет упражнений</p>
                            <p class="mt-1 text-xs text-zinc-500 dark:text-zinc-400">Добавьте первое упражнение, чтобы собрать тренировку.</p>
                        </div>
                    `}
                    <button type="button" data-builder-action="add-exercise" class="w-full py-3 rounded-2xl border border-dashed border-zinc-300 dark:border-white/15 text-sm font-semibold text-zinc-600 dark:text-zinc-300">
                        + Добавить упражнение
                    </button>
                </div>
                <div class="sticky bottom-0 p-4 border-t border-zinc-200 dark:border-white/10 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md flex gap-2 flex-shrink-0 drum-sheet-safe">
                    ${footerButtons.join('')}
                </div>
            `;
            bindConfigEvents();
        };

        const syncFromDom = () => {
            const nameInput = document.getElementById('bw-draft-name');
            if (nameInput) draft.name = nameInput.value.trim();
            sheet.querySelectorAll('[data-draft-index]').forEach((card) => {
                const idx = parseInt(card.dataset.draftIndex, 10);
                const ex = draft.exercises[idx];
                if (!ex) return;
                const sets = toInt(card.querySelector('.cfg-sets')?.value, isCardioType(ex.exerciseType) ? 1 : 3);
                ex.targetSets = Math.max(1, Math.min(10, sets));
                if (isCardioType(ex.exerciseType)) {
                    const minutes = toFloatOrNull(card.querySelector('.cfg-duration')?.value);
                    ex.targetDurationSeconds = minutes && minutes > 0 ? Math.round(minutes * 60) : null;
                    const km = toFloatOrNull(card.querySelector('.cfg-distance')?.value);
                    ex.targetDistanceM = km && km > 0 ? Math.round(km * 1000) : null;
                } else {
                    ex.targetReps = Math.max(1, Math.min(50, toInt(card.querySelector('.cfg-reps')?.value, 10)));
                    ex.restSeconds = Math.max(0, Math.min(300, toInt(card.querySelector('.cfg-rest')?.value, 90)));
                }
            });
        };

        const setBusy = (busy, activeAction) => {
            sheet.querySelectorAll('[data-builder-action]').forEach((btn) => {
                if (['add-exercise', 'move-up', 'move-down', 'remove-exercise'].includes(btn.dataset.builderAction)) return;
                btn.disabled = Boolean(busy);
                if (!busy && btn.dataset.originalText) {
                    btn.textContent = btn.dataset.originalText;
                    delete btn.dataset.originalText;
                }
            });
            if (busy && activeAction) {
                const btn = sheet.querySelector(`[data-builder-action="${activeAction}"]`);
                if (btn) {
                    if (!btn.dataset.originalText) btn.dataset.originalText = btn.textContent;
                    btn.textContent = 'Подождите...';
                }
            }
        };

        const handleAction = async (action, index, event) => {
            const appToken = app.state.tokens.access;
            if (action === 'move-up' || action === 'move-down') {
                syncFromDom();
                const target = action === 'move-up' ? index - 1 : index + 1;
                if (target < 0 || target >= draft.exercises.length) return;
                [draft.exercises[index], draft.exercises[target]] = [draft.exercises[target], draft.exercises[index]];
                renderHtml();
                return;
            }
            if (action === 'remove-exercise') {
                syncFromDom();
                draft.exercises.splice(index, 1);
                renderHtml();
                return;
            }
            if (action === 'add-exercise') {
                syncFromDom();
                const picked = await ExercisePicker.open({
                    app,
                    token: appToken,
                    multi: true,
                    title: 'Добавить упражнение',
                    selectButtonText: 'Добавить',
                });
                if (!picked?.length) return;
                const newItems = this.draftExercisesFromCatalogRows(picked);
                const existingIds = new Set(draft.exercises.map((ex) => ex.catalogId).filter((id) => id != null).map(Number));
                for (const item of newItems) {
                    if (item.catalogId != null && existingIds.has(Number(item.catalogId))) continue;
                    draft.exercises.push(item);
                    if (item.catalogId != null) existingIds.add(Number(item.catalogId));
                }
                renderHtml();
                return;
            }

            syncFromDom();
            if (!draft.exercises.length && action !== 'delete-day') {
                app.showToast('Добавьте хотя бы одно упражнение', 'error');
                return;
            }
            if (!String(draft.name || '').trim()) {
                draft.name = context === 'program-day' ? `День ${(Number(draft.dayIndex) || 0) + 1}` : 'Моя тренировка';
            }

            if (action === 'start-now') {
                await this.startDraftNow(app, draft, setBusy);
                return;
            }
            if (action === 'add-active') {
                await this.addDraftToActiveSession(app, draft, activeSession, options, setBusy);
                return;
            }
            if (action === 'save') {
                if (!isOnline(app)) {
                    app.showToast('Для сохранения нужно подключение', 'info');
                    return;
                }
                const destination = (context === 'repeat' || context === 'from-last')
                    ? { type: 'template' }
                    : await this.openSaveDestinationSheet(app, draft);
                if (!destination) return;
                setBusy(true, action);
                try {
                    const saved = await this.saveDraftDestination(app, draft, destination);
                    this.closeBuildModal();
                    app.showToast(destination.type === 'program' ? 'День плана сохранён' : 'Шаблон тренировки сохранён!', 'success');
                    if (destination.type === 'program') {
                        await this.openWorkoutView(app, 'program', { id: saved.programId });
                    } else if (this.route?.view === 'templates' || this.route?.view === 'template') {
                        await this.openWorkoutView(app, 'templates');
                    } else {
                        await this.openWorkoutView(app, 'home');
                    }
                } catch (err) {
                    app.showToast(err?.message || 'Ошибка сохранения', 'error');
                    setBusy(false);
                }
                return;
            }
            if (action === 'save-edit' || action === 'save-edit-start') {
                if (!isOnline(app)) {
                    app.showToast('Для сохранения нужно подключение', 'info');
                    return;
                }
                setBusy(true, action);
                try {
                    const payload = { name: draft.name || 'Моя тренировка', exercises: this.draftToTemplateExercises(draft) };
                    const updated = await API.request('PATCH', `/workouts/templates/${draft.templateId}`, payload, appToken, false, true);
                    this.closeBuildModal();
                    app.showToast('Шаблон обновлён!', 'success');
                    if (action === 'save-edit-start') {
                        await this.startTemplateSession(app, updated, null, { withAi: false });
                    } else if (this.route?.view === 'template' && String(this.route?.id) === String(draft.templateId)) {
                        await this.openWorkoutView(app, 'template', { id: draft.templateId });
                    } else if (this.route?.view === 'templates') {
                        await this.openWorkoutView(app, 'templates');
                    } else {
                        await this.openWorkoutView(app, 'home');
                    }
                } catch (err) {
                    app.showToast(err?.message || 'Ошибка обновления', 'error');
                    setBusy(false);
                }
                return;
            }
            if (action === 'save-day' || action === 'save-day-next') {
                if (!isOnline(app)) {
                    app.showToast('Для сохранения нужно подключение', 'info');
                    return;
                }
                setBusy(true, action);
                try {
                    const saved = await this.saveProgramDay(app, draft, options);
                    app.showToast('День плана сохранён', 'success');
                    if (action === 'save-day-next') {
                        this.closeBuildModal();
                        const nextIndex = (Number(draft.template?.program_day_index ?? draft.dayIndex ?? 0) || 0) + 1;
                        await this.openWorkoutBuilder(app, {
                            context: 'program-day',
                            programId: saved.programId,
                            dayIndex: nextIndex,
                            dayName: `День ${nextIndex + 1}`,
                            onSaved: options.onSaved,
                        });
                        return;
                    }
                    this.closeBuildModal();
                    if (options.onSaved) {
                        options.onSaved(saved);
                    } else {
                        await this.openWorkoutView(app, 'program', { id: saved.programId });
                    }
                } catch (err) {
                    app.showToast(err?.message || 'Ошибка сохранения дня', 'error');
                    setBusy(false);
                }
                return;
            }
            if (action === 'delete-day') {
                if (!draft.templateId) return;
                if (!(await Components.confirmModal({
                    title: 'Удалить день плана?',
                    message: 'День будет удалён из плана. Тренировка останется в «Шаблонах».',
                    confirmText: 'Удалить',
                    confirmClass: 'bg-red-600 hover:bg-red-700 text-white shadow-md',
                    cancelText: 'Назад',
                }))) return;
                setBusy(true, action);
                try {
                    await API.request('DELETE', `/workouts/templates/${draft.templateId}`, null, appToken, false, true);
                    this.closeBuildModal();
                    app.showToast('День удалён', 'info');
                    if (options.onSaved) options.onSaved({ programId: draft.programId, deleted: true });
                    else if (draft.programId) await this.openWorkoutView(app, 'program', { id: draft.programId });
                } catch (err) {
                    app.showToast(err?.message || 'Ошибка удаления дня', 'error');
                    setBusy(false);
                }
            }
        };

        const bindConfigEvents = () => {
            sheet.querySelectorAll('[data-builder-action]').forEach((btn) => {
                if (btn.dataset.builderBound) return;
                btn.dataset.builderBound = '1';
                btn.addEventListener('click', (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    const action = btn.dataset.builderAction;
                    const index = btn.dataset.index != null ? parseInt(btn.dataset.index, 10) : -1;
                    handleAction(action, index, event);
                });
            });
            const nameInput = document.getElementById('bw-draft-name');
            nameInput?.addEventListener('input', () => { draft.name = nameInput.value; });
            sheet.querySelector('[data-action="close-build-workout"]')?.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                this.closeBuildModal();
            });
        };

        renderHtml();
    },

    // ------------------------------------------------------------------
    // Save / start helpers
    // ------------------------------------------------------------------
    async saveProgramDay(app, draft, options = {}) {
        const token = app.state.tokens.access;
        const payload = {
            name: draft.name || `День ${(Number(draft.dayIndex) || 0) + 1}`,
            description: draft.template?.description || null,
            exercises: this.draftToTemplateExercises(draft),
        };
        let programId = draft.programId ?? options.programId ?? null;
        if (draft.templateId) {
            const template = await API.request(
                'PATCH',
                `/workouts/templates/${draft.templateId}`,
                { name: payload.name, exercises: payload.exercises },
                token,
                false,
                true,
            );
            return { programId: template?.program_id ?? programId, template };
        }
        if (!programId) {
            const program = await API.postImmediate('/workouts/programs', {
                name: `Мой план · ${draft.name || 'Тренировка'}`,
                preset: 'custom',
            }, token);
            programId = program.id;
        }
        const template = await API.postImmediate(
            `/workouts/programs/${programId}/days`,
            payload,
            token,
        );
        return { programId, template };
    },

    async saveDraftDestination(app, draft, destination) {
        const token = app.state.tokens.access;
        const exercises = this.draftToTemplateExercises(draft);
        const name = String(draft.name || '').trim() || 'Моя тренировка';
        if (destination.type === 'program') {
            let programId = destination.programId;
            if (!programId) {
                const program = await API.postImmediate('/workouts/programs', {
                    name: `Мой план · ${name}`,
                    preset: 'custom',
                }, token);
                programId = program.id;
            }
            const template = await API.postImmediate(`/workouts/programs/${programId}/days`, {
                name,
                exercises,
            }, token);
            return { programId, template };
        }
        const template = await API.postImmediate('/workouts/templates', { name, exercises }, token);
        return { template };
    },

    openSaveDestinationSheet(app, draft) {
        return new Promise(async (resolve) => {
            let programs = [];
            try {
                const result = await API.get('/workouts/programs', app.state.tokens.access);
                programs = Array.isArray(result) ? result : [];
            } catch (error) {
                programs = [];
            }
            const existing = document.getElementById('builder-destination-sheet');
            if (existing) existing.remove();
            const sheet = document.createElement('div');
            sheet.id = 'builder-destination-sheet';
            sheet.className = 'drum-sheet fixed inset-0 z-[65] pointer-events-auto';
            sheet.innerHTML = `
                <div class="drum-sheet-backdrop absolute inset-0 bg-black/40 dark:bg-black/60" data-bs-close></div>
                <div class="drum-sheet-panel absolute bottom-0 left-0 right-0 flex max-h-[85dvh] flex-col rounded-t-2xl border-t border-zinc-200 bg-white text-zinc-900 dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100" role="dialog" aria-modal="true" aria-labelledby="builder-dest-title">
                    <div class="drum-sheet-handle mx-auto h-1 w-10 flex-shrink-0 rounded-full bg-zinc-300 dark:bg-white/20"></div>
                    <div class="flex items-start justify-between gap-3 px-4 pb-2 pt-1">
                        <div>
                            <div class="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Назначение</div>
                            <h2 id="builder-dest-title" class="text-base font-bold">Куда сохранить?</h2>
                        </div>
                        <button type="button" data-bs-close class="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-sm text-zinc-500 dark:bg-white/5 dark:text-zinc-400">✕</button>
                    </div>
                    <div class="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 pb-5">
                        <button type="button" data-bs-dest="template" class="drum-option w-full">
                            <span class="drum-option__icon">▦</span>
                            <span class="min-w-0 flex-1 text-left">
                                <span class="block text-sm font-semibold">Шаблон</span>
                                <span class="block text-[11px] text-zinc-500">Отдельная тренировка в разделе «Шаблоны»</span>
                            </span>
                        </button>
                        ${programs.length ? `
                            <div class="pt-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">День плана</div>
                            ${programs.map((program) => `
                                <button type="button" data-bs-dest="program" data-program-id="${Number(program.id)}" class="drum-option w-full">
                                    <span class="drum-option__icon">◷</span>
                                    <span class="min-w-0 flex-1 text-left">
                                        <span class="block truncate text-sm font-semibold">${this.escapeHtml(program.name || 'Мой план')}</span>
                                        <span class="block text-[11px] text-zinc-500">${(program.days || []).length} дн. · сохранить как новый день</span>
                                    </span>
                                </button>
                            `).join('')}
                        ` : ''}
                        <button type="button" data-bs-dest="program-new" class="drum-option w-full">
                            <span class="drum-option__icon">+</span>
                            <span class="min-w-0 flex-1 text-left">
                                <span class="block text-sm font-semibold">${programs.length ? 'В новый план' : 'День нового плана'}</span>
                                <span class="block text-[11px] text-zinc-500">Создать план тренировок и добавить этот день</span>
                            </span>
                        </button>
                    </div>
                </div>
            `;
            let settled = false;
            const onEsc = (event) => {
                if (event.key === 'Escape' && !settled) close(null);
            };
            const close = (value) => {
                if (settled) return;
                settled = true;
                document.removeEventListener('keydown', onEsc);
                sheet.remove();
                resolve(value);
            };
            sheet.addEventListener('click', (event) => {
                if (event.target.closest('[data-bs-close]') || event.target === sheet.querySelector('.drum-sheet-backdrop')) {
                    close(null);
                    return;
                }
                const templateBtn = event.target.closest('[data-bs-dest="template"]');
                if (templateBtn) {
                    close({ type: 'template' });
                    return;
                }
                const programBtn = event.target.closest('[data-bs-dest="program"]');
                if (programBtn) {
                    close({ type: 'program', programId: Number(programBtn.dataset.programId) });
                    return;
                }
                const newBtn = event.target.closest('[data-bs-dest="program-new"]');
                if (newBtn) {
                    close({ type: 'program', programId: null });
                }
            });
            document.addEventListener('keydown', onEsc);
            (document.getElementById('modals') || document.body).appendChild(sheet);
        });
    },

    async startDraftNow(app, draft, setBusy) {
        const token = app.state.tokens.access;
        const payload = this.buildWorkoutSessionPayloadFromDraft(draft);
        if (setBusy) setBusy(true, 'start-now');
        if (!isOnline(app)) {
            const local = await this.startLocalSessionFromDraft(app, draft, payload, { alreadyQueued: false });
            this.closeBuildModal();
            await this.renderWorkoutScreen(app.elements.pageContent, app, local.key);
            return;
        }
        try {
            const session = await API.post('/workouts/sessions', payload, token);
            this.closeBuildModal();
            await this.renderWorkoutScreen(app.elements.pageContent, app, session.id);
        } catch (error) {
            if (error?.offlineQueued || error?.isNetworkError) {
                const local = await this.startLocalSessionFromDraft(app, draft, payload, { alreadyQueued: Boolean(error?.offlineQueued) });
                this.closeBuildModal();
                await this.renderWorkoutScreen(app.elements.pageContent, app, local.key);
                return;
            }
            app.showToast(error?.message || 'Ошибка запуска тренировки', 'error');
            if (setBusy) setBusy(false);
        }
    },

    async startLocalSessionFromDraft(app, draft, payload, { alreadyQueued = false } = {}) {
        const session = this.buildEmptyLocalSession();
        session.name = payload.name || draft.name || 'Тренировка';
        session.exercises = (draft.exercises || []).map((ex, index) =>
            this.buildLocalExerciseFromDraft(ex, { order: index, tempId: TEMP_EXERCISE_ID_BASE - index })
        );
        session.creationPending = true;
        this.exercisesModified = true;
        this.saveLocalSession(session);

        const token = app?.state?.tokens?.access || null;
        if (alreadyQueued) {
            const pending = await API.readQueue().catch(() => []);
            const match = [...pending]
                .reverse()
                .find((item) => item.method === 'POST'
                    && item.endpoint === '/workouts/sessions'
                    && !item.offlineSessionKey);
            if (match) {
                await API.markQueuedRequest('POST', '/workouts/sessions', {
                    offlineSessionKey: session.key,
                    isSessionCreation: true,
                });
            } else {
                await API.enqueueRequest('POST', '/workouts/sessions', payload, token, {
                    offlineSessionKey: session.key,
                    isSessionCreation: true,
                });
            }
        } else {
            await API.enqueueRequest('POST', '/workouts/sessions', payload, token, {
                offlineSessionKey: session.key,
                isSessionCreation: true,
            });
        }
        app?.showToast(OFFLINE_START_MESSAGE, 'info');
        return session;
    },

    async addDraftToActiveSession(app, draft, activeSession, options, setBusy) {
        let session = activeSession || null;
        const token = app.state.tokens.access;
        if (!session) {
            session = this.getActiveLocalSession()
                || this.currentSession
                || await API.get('/workouts/sessions/active', token).catch(() => null);
        }
        if (!session || !(session.id || session.key)) {
            app.showToast('Активная тренировка не найдена', 'error');
            if (setBusy) setBusy(false);
            return;
        }
        const sessionId = session.isLocal ? session.key : session.id;
        if (setBusy) setBusy(true, 'add-active');
        try {
            const rows = [];
            for (const draftEx of draft.exercises) {
                const catalogRow = this.catalogRowForDraftExercise(draftEx, []) || {
                    id: draftEx.catalogId,
                    name: draftEx.name,
                    exercise_type: draftEx.exerciseType,
                    equipment: draftEx.equipment,
                    muscle_group: draftEx.muscleGroup,
                };
                rows.push({ draftEx, catalogRow });
            }
            for (const { draftEx, catalogRow } of rows) {
                await this.addCatalogExerciseToSession(app, session, sessionId, catalogRow, {
                    render: false,
                    draftExercise: draftEx,
                });
            }
            const sessionKey = this.isLocalSession(session) ? session.key : sessionId;
            this.closeBuildModal();
            app.showToast('Упражнения добавлены в тренировку', 'success');
            await this.renderWorkoutScreen(app.elements.pageContent, app, sessionKey);
        } catch (error) {
            app.showToast(error?.message || 'Ошибка добавления упражнений', 'error');
            if (setBusy) setBusy(false);
        }
    },

    // ------------------------------------------------------------------
    // Local catalog helpers and in-session add
    // ------------------------------------------------------------------
    buildLocalExerciseFromCatalog(ex, {
        order = 0,
        tempId = null,
        setsCount = null,
        reps = null,
        restSeconds = null,
        durationSeconds = null,
        distanceM = null,
        exerciseType = null,
        notes = undefined,
    } = {}) {
        const newExerciseId = tempId ?? (TEMP_EXERCISE_ID_BASE - Math.floor(Math.random() * 100000));
        const type = exerciseType || ex.exercise_type || 'weight_reps';
        const cardio = isCardioType(type);
        const count = Math.max(1, toInt(setsCount, cardio ? 1 : 3));
        const exNotes = notes !== undefined
            ? notes
            : (ex.muscle_group ? `${ex.muscle_group} / ${ex.equipment}` : null);
        const exerciseRest = cardio ? null : Math.max(0, toInt(restSeconds != null ? restSeconds : 90, 90));
        return {
            id: newExerciseId,
            catalog_id: ex.id != null && Number.isFinite(Number(ex.id)) ? Number(ex.id) : null,
            name: ex.name,
            order,
            notes: exNotes,
            exercise_type: type,
            equipment: ex.equipment ?? null,
            muscle_targets: Array.isArray(ex.muscle_targets) ? ex.muscle_targets : [],
            rest_seconds: exerciseRest,
            superset_group: null,
            sets: Array.from({ length: count }, (_, i) => cardio ? {
                id: TEMP_SET_ID_BASE - newExerciseId * 10 - i,
                exercise_id: newExerciseId,
                set_number: i + 1,
                weight_kg: null,
                reps: null,
                duration_seconds: durationSeconds != null ? Number(durationSeconds) : null,
                distance_m: type === 'duration_distance' && distanceM != null ? Number(distanceM) : null,
                rest_seconds: null,
                is_completed: false,
            } : {
                id: TEMP_SET_ID_BASE - newExerciseId * 10 - i,
                exercise_id: newExerciseId,
                set_number: i + 1,
                weight_kg: 0,
                reps: reps != null ? Number(reps) : 10,
                rest_seconds: restSeconds != null ? Number(restSeconds) : 90,
                is_completed: false,
            }),
        };
    },

    /**
     * Add one catalog exercise to an active local or server session.
     * Local and server defaults match: strength = 3 sets x 10, rest 90;
     * cardio = 1 set with empty time/distance.
     */
    async addCatalogExerciseToSession(app, session, sessionId, ex, { render = true, draftExercise = null } = {}) {
        if (!session || !ex) return null;
        const isLocal = this.isLocalSession(session);
        const sessionKey = session.isLocal ? session.key : sessionId ?? session.id;
        const exerciseType = draftExercise?.exerciseType || ex.exercise_type || 'weight_reps';
        const cardio = isCardioType(exerciseType);
        const targetSets = draftExercise ? draftExercise.targetSets : (cardio ? 1 : 3);
        const targetReps = draftExercise ? draftExercise.targetReps : 10;
        const targetRest = draftExercise ? draftExercise.restSeconds : 90;
        const durationSeconds = draftExercise?.targetDurationSeconds ?? null;
        const distanceM = draftExercise?.targetDistanceM ?? null;

        if (isLocal) {
            const maxOrder = Math.max(-1, ...(session.exercises || []).map((e) => e.order ?? 0));
            const newLocalEx = draftExercise
                ? this.buildLocalExerciseFromDraft(draftExercise, { order: maxOrder + 1 })
                : this.buildLocalExerciseFromCatalog(ex, {
                    order: maxOrder + 1,
                    setsCount: targetSets,
                    reps: targetReps,
                    restSeconds: targetRest,
                    durationSeconds,
                    distanceM,
                    exerciseType,
                });
            session.exercises = [...(session.exercises || []), newLocalEx];
            this.exercisesModified = true;
            this.persistLocalSession(session);
            if (render) {
                await this.renderWorkoutScreen(app.elements.pageContent, app, sessionKey);
            }
            return newLocalEx;
        }

        const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const optimisticEx = {
            id: tempId,
            catalog_id: ex.id ?? ex.catalogId ?? null,
            name: ex.name,
            order: Math.max(-1, ...(session.exercises?.map((e) => e.order ?? 0) || [])) + 1,
            notes: ex.muscle_group ? `${ex.muscle_group} / ${ex.equipment}` : null,
            sets: Array.from({ length: Math.max(1, targetSets) }, (_, i) => ({
                id: `temp-set-${tempId}-${i}`,
                exercise_id: tempId,
                set_number: i + 1,
                weight_kg: cardio ? null : 0,
                reps: cardio ? null : (targetReps || 10),
                duration_seconds: cardio ? durationSeconds : null,
                distance_m: cardio ? distanceM : null,
                rest_seconds: cardio ? null : (targetRest != null ? targetRest : 90),
                is_completed: false,
            })),
            exercise_type: exerciseType,
            equipment: ex.equipment ?? null,
            muscle_targets: Array.isArray(ex.muscle_targets) ? ex.muscle_targets : [],
            rest_seconds: cardio ? null : (targetRest != null ? Number(targetRest) : 90),
            superset_group: draftExercise?.supersetGroup || null,
        };

        session.exercises = [...(session.exercises || []), optimisticEx];
        this.exercisesModified = true;
        this.persistLocalSession(session);

        try {
            await app.ensureFreshToken();
            const body = {
                exercise_id: ex.id ?? ex.catalogId,
                target_sets: targetSets,
                default_reps: cardio ? null : targetReps,
                default_rest_seconds: cardio ? null : targetRest,
                superset_group: draftExercise?.supersetGroup || null,
            };
            if (cardio) {
                if (durationSeconds != null) body.target_duration_seconds = Math.round(Number(durationSeconds));
                if (distanceM != null) body.target_distance_m = Math.round(Number(distanceM));
            }
            await API.post(`/workouts/sessions/${sessionId}/exercises`, body, app.state.tokens.access);
            app.showToast('Упражнение добавлено!', 'success');
            if (render) {
                await this.renderWorkoutScreen(app.elements.pageContent, app, sessionId);
            }
            return optimisticEx;
        } catch (err) {
            if (!err?.offlineQueued) {
                app.showToast(err.message || 'Ошибка добавления упражнения', 'error');
                session.exercises = (session.exercises || []).filter((e) => e.id !== optimisticEx.id);
                this.persistLocalSession(session);
                if (render) {
                    await this.renderWorkoutScreen(app.elements.pageContent, app, sessionId);
                }
                return null;
            }
            if (render) {
                await this.renderWorkoutScreen(app.elements.pageContent, app, sessionId);
            }
            return optimisticEx;
        }
    },

    async addCatalogExercisesToSession(app, session, sessionId, list) {
        const exercises = Array.isArray(list) ? list.filter(Boolean) : [];
        if (!exercises.length) return [];
        const added = [];
        for (const ex of exercises) {
            added.push(await this.addCatalogExerciseToSession(app, session, sessionId, ex, { render: false }));
        }
        const sessionKey = this.isLocalSession(session) ? session.key : sessionId ?? session.id;
        await this.renderWorkoutScreen(app.elements.pageContent, app, sessionKey);
        return added.filter(Boolean);
    },

    async createLocalSessionFromCatalog(app, exercises, { name = 'Свободная тренировка' } = {}) {
        const picked = Array.isArray(exercises) ? exercises.filter(Boolean) : [];
        const session = this.buildEmptyLocalSession();
        session.name = name;
        session.exercises = picked.map((ex, index) =>
            this.buildLocalExerciseFromCatalog(ex, { order: index, tempId: TEMP_EXERCISE_ID_BASE - index })
        );
        this.exercisesModified = true;
        this.saveLocalSession(session);
        await this.renderWorkoutScreen(app.elements.pageContent, app, session.key);
        return session;
    },

    /**
     * Body map / muscle explorer entries all go through WorkoutBuilder now:
     * with an active session -> add-to-active builder, otherwise -> create.
     */
    async commitPickedCatalogExercises(app, exercises) {
        const picked = Array.isArray(exercises) ? exercises.filter(Boolean) : [];
        if (!picked.length) return null;
        let activeSession = null;
        if (this.getActiveLocalSession()) {
            activeSession = this.getActiveLocalSession();
        } else if (this.currentSession && !this.isLocalSession(this.currentSession) && this.currentSession.id
            && (this.currentSession.status === 'active' || !this.currentSession.status)) {
            activeSession = this.currentSession;
        } else if (isOnline(app)) {
            try {
                const active = await API.get('/workouts/sessions/active', app?.state?.tokens?.access);
                if (active && active.status === 'active') activeSession = active;
            } catch (error) {
                activeSession = null;
            }
        }
        if (activeSession) {
            return this.openWorkoutBuilder(app, {
                context: 'add-to-active',
                preSelected: picked,
                session: activeSession,
                sessionKey: activeSession.isLocal ? activeSession.key : activeSession.id,
            });
        }
        return this.openWorkoutBuilder(app, {
            context: 'create',
            preSelected: picked,
        });
    },

    async showAddExerciseModal(app, session, sessionId) {
        if (this.addExerciseModalOpen) return;
        this.addExerciseModalOpen = true;
        this.app = app;

        try {
            const token = app.state.tokens.access;
            const picked = await ExercisePicker.open({
                app,
                token,
                multi: true,
                title: 'Добавить упражнение',
                selectButtonText: 'Добавить',
            });
            if (!picked?.length) return;
            await this.addCatalogExercisesToSession(app, session, sessionId, picked);
        } finally {
            this.addExerciseModalOpen = false;
        }
    },
};
