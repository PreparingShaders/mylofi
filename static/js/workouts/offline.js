/**
 * Offline workout lifecycle: the purely local session built from a template or
 * from scratch, set patches recorded against temporary ids, replayed queue
 * items, and the local complete/cancel paths that build the sync payload.
 *
 * Methods are mixed into the `Workouts` singleton, so `this` and shared state
 * resolve exactly as before.
 */
import { API } from '../api.js';
import {
    LOCAL_SESSION_KEY,
    LOCAL_SESSION_PLACEHOLDER,
    OFFLINE_START_MESSAGE,
    OFFLINE_COMPLETE_MESSAGE,
    TEMP_EXERCISE_ID_BASE,
    TEMP_SET_ID_BASE,
} from './constants.js';

export const offlineMethods = {
    isLocalSession(session) {
        return !!session && session.isLocal === true;
    },

    buildLocalSessionFromTemplate(template) {
        let setCounter = 0;
        const exercises = [...(template.exercises || [])]
            .sort((a, b) => (a.order || 0) - (b.order || 0))
            .map((ex, index) => {
                const exerciseId = TEMP_EXERCISE_ID_BASE - index;
                const exerciseType = ex.exercise_type || 'weight_reps';
                const cardio = exerciseType !== 'weight_reps';
                const targetSets = Math.max(1, ex.target_sets || 1);
                const restSeconds = cardio ? null : Math.max(0, Number(ex.rest_seconds ?? 90));
                return {
                    id: exerciseId,
                    catalog_id: ex.catalog_id ?? null,
                    name: ex.name,
                    order: ex.order ?? index,
                    notes: ex.notes ?? null,
                    exercise_type: exerciseType,
                    equipment: ex.equipment ?? null,
                    muscle_targets: Array.isArray(ex.muscle_targets) ? ex.muscle_targets : [],
                    rest_seconds: restSeconds,
                    superset_group: ex.superset_group ?? null,
                    sets: Array.from({ length: targetSets }, (_, i) => {
                        setCounter += 1;
                        return cardio ? {
                            id: TEMP_SET_ID_BASE - setCounter,
                            exercise_id: exerciseId,
                            set_number: i + 1,
                            weight_kg: null,
                            reps: null,
                            duration_seconds: ex.target_duration_seconds ?? null,
                            distance_m: ex.target_distance_m ?? null,
                            rest_seconds: null,
                            is_completed: false,
                        } : {
                            id: TEMP_SET_ID_BASE - setCounter,
                            exercise_id: exerciseId,
                            set_number: i + 1,
                            weight_kg: i === 0 ? (ex.target_weight_kg ?? 0) : 0,
                            reps: ex.target_reps || 10,
                            rest_seconds: restSeconds,
                            is_completed: false,
                        };
                    }),
                };
            });

        return {
            key: `local-${Date.now()}`,
            isLocal: true,
            status: 'active',
            template_id: template.id ?? template.template_id ?? null,
            program_id: template.program_id ?? null,
            program_day_index: template.program_day_index ?? template.day_index ?? null,
            name: template.name || 'Тренировка',
            started_at: new Date().toISOString(),
            completed_at: null,
            duration_seconds: null,
            exercises,
            pendingPatches: [],
            remoteSessionId: null,
            setIdMap: {},
        };
    },

    /**
     * Repeat a finished session as a fresh local workout.
     *
     * The source session is read-only history: its exercise and set ids belong
     * to the server, so the new session gets temporary negative ids exactly like
     * a template-backed local session. Completed sets become the target weight
     * and reps; if a set was never completed the exercise still keeps its shape
     * from the set count.
     */
    buildLocalSessionFromSession(source) {
        let setCounter = 0;
        const exercises = (source?.exercises || [])
            .filter(ex => ex && ex.name)
            .map((ex, index) => {
                const exerciseId = TEMP_EXERCISE_ID_BASE - index;
                const exerciseType = ex.exercise_type || 'weight_reps';
                const cardio = exerciseType !== 'weight_reps';
                const sourceSets = [...(ex.sets || [])].sort((a, b) => (a.set_number || 0) - (b.set_number || 0));
                const reference = sourceSets.find(set => set.is_completed && (
                    set.weight_kg > 0 || set.reps > 0 || set.duration_seconds > 0 || set.distance_m > 0
                ))
                    || sourceSets[0]
                    || null;
                const targetSets = Math.max(1, sourceSets.length || ex.target_sets || 1);
                const targetWeight = reference?.weight_kg ?? ex.target_weight_kg ?? 0;
                const targetReps = reference?.reps ?? ex.target_reps ?? 10;
                const restSeconds = cardio
                    ? null
                    : Math.max(0, Number(ex.rest_seconds ?? reference?.rest_seconds ?? 90));
                return {
                    id: exerciseId,
                    catalog_id: ex.catalog_id ?? null,
                    name: ex.name,
                    order: ex.order ?? index,
                    notes: ex.notes ?? null,
                    exercise_type: exerciseType,
                    equipment: ex.equipment ?? null,
                    muscle_targets: Array.isArray(ex.muscle_targets) ? ex.muscle_targets : [],
                    rest_seconds: restSeconds,
                    superset_group: ex.superset_group ?? null,
                    sets: Array.from({ length: targetSets }, (_, i) => {
                        setCounter += 1;
                        return cardio ? {
                            id: TEMP_SET_ID_BASE - setCounter,
                            exercise_id: exerciseId,
                            set_number: i + 1,
                            weight_kg: null,
                            reps: null,
                            duration_seconds: i === 0 ? (reference?.duration_seconds ?? null) : null,
                            distance_m: i === 0 ? (reference?.distance_m ?? null) : null,
                            incline_percent: reference?.incline_percent ?? null,
                            resistance_level: reference?.resistance_level ?? null,
                            rest_seconds: null,
                            is_completed: false,
                        } : {
                            id: TEMP_SET_ID_BASE - setCounter,
                            exercise_id: exerciseId,
                            set_number: i + 1,
                            weight_kg: i === 0 ? targetWeight : 0,
                            reps: targetReps,
                            rest_seconds: restSeconds,
                            is_completed: false,
                        };
                    }),
                };
            });

        return {
            key: `local-${Date.now()}`,
            isLocal: true,
            status: 'active',
            name: source?.name ? `${source.name}` : 'Повтор тренировки',
            started_at: new Date().toISOString(),
            completed_at: null,
            duration_seconds: null,
            exercises,
            pendingPatches: [],
            remoteSessionId: null,
            setIdMap: {},
        };
    },

    /**
     * Create a completely empty local workout session (no exercises).
     * Used for "Free-form Workout" / "Blank Slate" flow.
     */
    buildEmptyLocalSession() {
        return {
            key: `local-${Date.now()}`,
            isLocal: true,
            status: 'active',
            name: 'Свободная тренировка',
            started_at: new Date().toISOString(),
            completed_at: null,
            duration_seconds: null,
            exercises: [],
            pendingPatches: [],
            remoteSessionId: null,
            setIdMap: {},
        };
    },

    // Repairs a workout from a catalog row. A session created before cardio
    // types shipped (or by an older build that added a catalog exercise without
    // its metadata) only knows the exercise name, so the stored `weight_reps`
    // default hid the time/distance fields. The catalog is the source of truth
    // for names; a stored cardio snapshot is never downgraded back to weight ×
    // reps. Local sessions are persisted after the repair, server sessions are
    // only corrected for the current render (the backend migration owns them).
    async hydrateSessionExerciseMeta(session) {
        const byName = await this.getExerciseMetaByName();
        const byId = await this.getExerciseMetaById();
        if ((!byName || byName.size === 0) && (!byId || byId.size === 0)) return false;

        let changed = false;
        for (const exercise of session?.exercises || []) {
            const key = String(exercise?.name || '').trim().toLowerCase();
            const meta = (exercise.catalog_id != null && byId?.get(String(exercise.catalog_id)))
                || byName?.get(key);
            if (!meta) continue;

            const storedType = exercise.exercise_type || 'weight_reps';
            const catalogType = meta.exercise_type || 'weight_reps';
            const allowedTypes = Array.isArray(meta.exercise_types) && meta.exercise_types.length
                ? meta.exercise_types
                : [catalogType];
            // Only upgrade the stale pre-cardio weight_reps default; a hybrid
            // row (e.g. Гребной тренажёр logged as strength) lists weight_reps
            // among its allowed modes and must keep the chosen mode.
            if (storedType === 'weight_reps' && catalogType !== 'weight_reps' && !allowedTypes.includes('weight_reps')) {
                exercise.exercise_type = catalogType;
                for (const set of exercise.sets || []) {
                    set.weight_kg = null;
                    set.reps = null;
                    set.rest_seconds = null;
                }
                changed = true;
            }

            if (!exercise.equipment && meta.equipment) {
                exercise.equipment = meta.equipment;
                changed = true;
            }
            if (!exercise.catalog_id && meta.id != null) {
                exercise.catalog_id = meta.id;
                changed = true;
            }
            const effectiveType = exercise.exercise_type || 'weight_reps';
            const hasTargets = (Array.isArray(exercise.muscle_targets) && exercise.muscle_targets.length > 0)
                || Boolean(exercise.muscle_targets_json);
            if (!hasTargets && effectiveType === 'weight_reps') {
                const modes = Array.isArray(meta.load_modes) ? meta.load_modes : [];
                const mode = modes.find((entry) => (entry?.exercise_type || 'weight_reps') === effectiveType);
                const modeTargets = Array.isArray(mode?.muscle_targets) ? mode.muscle_targets : [];
                if (modeTargets.length) {
                    exercise.muscle_targets = modeTargets;
                    changed = true;
                } else if (Array.isArray(meta.muscle_targets) && meta.muscle_targets.length) {
                    exercise.muscle_targets = meta.muscle_targets;
                    changed = true;
                }
            }
            const cardio = (exercise.exercise_type || 'weight_reps') !== 'weight_reps';
            if (exercise.rest_seconds == null && !cardio) {
                exercise.rest_seconds = 90;
                changed = true;
            }
            if (cardio) exercise.rest_seconds = null;
            if (exercise.superset_group == null) exercise.superset_group = null;
        }

        if (changed && this.isLocalSession(session)) {
            this.persistLocalSession(session);
            this.autoSaveSession(session);
        }
        return changed;
    },

    recordLocalSetPatch(sessionKey, setId, patch) {
        const session = this.getLocalSession();
        if (!session || session.key !== sessionKey) return;
        const pending = session.pendingPatches || [];
        const existing = pending.find(item => item.setId === setId);
        if (existing) {
            Object.assign(existing.patch, patch);
        } else {
            pending.push({ setId, patch: { ...patch } });
        }
        session.pendingPatches = pending;
        this.saveLocalSession(session);
    },

    mapLocalSetId(session, setId) {
        if (!this.isLocalSession(session)) return setId;
        return session.setIdMap?.[String(setId)] ?? null;
    },

    // Check if a set ID is a real server-assigned ID (positive integer)
    isRealSetId(setId) {
        return typeof setId === 'number' && setId > 0 && Number.isInteger(setId);
    },

    // Queue items referring to a not-yet-synced local session are rewritten once the
    // real session (and its set ids) are known; `false` means "not ready yet".
    resolveQueuedItem(item) {
        if (!item?.offlineSessionKey) return item;
        if (!item.endpoint.includes(LOCAL_SESSION_PLACEHOLDER)) return item;
        const session = this.getLocalSession();
        const remoteSessionId = session?.remoteSessionId ?? null;
        
        // If this IS the session creation request, it doesn't need placeholder replacement
        // The server will create the session and return the real ID
        if (item.isSessionCreation) {
            return item;  // Send as-is to create session on server
        }
        
        if (!remoteSessionId) {
            // Session creation failed or not processed yet
            return session?.createFailed ? item : false;
        }
        
        // Replace placeholder with real session ID for completion/patches
        return {
            ...item,
            endpoint: item.endpoint.replace(LOCAL_SESSION_PLACEHOLDER, String(remoteSessionId)),
        };
    },

    async handleSyncedItem(item, response, { failed = false } = {}) {
        if (!item?.offlineSessionKey) {
            const closedMatch = item?.endpoint?.match(/^\/workouts\/sessions\/(\d+)\/(complete|cancel)$/);
            if (closedMatch && !failed) {
                const sessionId = parseInt(closedMatch[1], 10);
                this.forgetLocallyClosedSession(sessionId);
                // The server has now seen the completion, so the local
                // recovery copy must go too; otherwise recoverCompletedSessions
                // uploads it again through /sync-offline on the next render.
                try {
                    localStorage.removeItem(`completed_session_${sessionId}`);
                    localStorage.removeItem(`session_${sessionId}`);
                } catch (error) {
                    console.warn('[Workouts] Failed to clear completed session copy:', error);
                }
            }
            return;
        }
        const session = this.getLocalSession();
        if (!session || session.key !== item.offlineSessionKey) {
            this.clearLocalSession();
            return;
        }

        if (failed && !session.remoteSessionId) {
            session.createFailed = true;
            this.saveLocalSession(session);
        }

        // NEW: Handle session creation response
        if (!failed && item.isSessionCreation && response?.id) {
            const session = this.getLocalSession();
            if (session && session.key === item.offlineSessionKey) {
                session.remoteSessionId = response.id;
                // Also capture exercise/set IDs from response for patch mapping
                const remoteExercises = response.exercises || [];
                const setIdMap = {};
                (session.exercises || []).forEach((localEx, exIndex) => {
                    const remoteEx = remoteExercises[exIndex]; // Template order matches
                    if (remoteEx) {
                        (localEx.sets || []).forEach((localSet, setIndex) => {
                            const remoteSet = (remoteEx.sets || [])[setIndex];
                            if (remoteSet) setIdMap[String(localSet.id)] = remoteSet.id;
                        });
                    }
                });
                session.setIdMap = setIdMap;
                this.saveLocalSession(session);
                console.log(`[Workouts] Session creation synced: local ${session.key} → server ${response.id}`);
            }
        }

        // Existing completion response path (when completion is the first response)
        if (!failed && response?.id && !session.remoteSessionId) {
            const remoteExercises = response.exercises || [];
            const findRemoteExercise = (localEx, exIndex) =>
                remoteExercises.find(remote => remote.name === localEx.name) || remoteExercises[exIndex];

            // The server creates exercises in template order, which may differ from the local one
            const setIdMap = {};
            (session.exercises || []).forEach((localEx, exIndex) => {
                const remoteEx = findRemoteExercise(localEx, exIndex);
                if (!remoteEx) return;
                (localEx.sets || []).forEach((localSet, setIndex) => {
                    const remoteSet = (remoteEx.sets || [])[setIndex];
                    if (remoteSet) setIdMap[String(localSet.id)] = remoteSet.id;
                });
            });

            session.remoteSessionId = response.id;
            session.setIdMap = setIdMap;
            const pendingPatches = session.pendingPatches || [];
            session.pendingPatches = [];
            this.saveLocalSession(session);

            const token = this.app?.state?.tokens?.access || null;

            // Replay offline edits against the real sets before any queued complete/cancel request
            for (const { setId, patch } of pendingPatches) {
                const realSetId = setIdMap[String(setId)];
                if (!realSetId) {
                    console.warn('[Workouts] Skipping offline patch for unmapped set', setId);
                    continue;
                }
                if (!this.isRealSetId(realSetId)) {
                    console.warn('[Workouts] Skipping offline patch for non-real set ID', realSetId);
                    continue;
                }
                await API.enqueueRequest('PATCH', `/workouts/sets/${realSetId}`, patch, token, { prepend: true });
            }

            const localOrder = (session.exercises || []).map(ex => ex.name);
            const remoteOrder = remoteExercises.map(ex => ex.name);
            const orderChanged = remoteOrder.length === localOrder.length
                && remoteOrder.some((name, i) => name !== localOrder[i]);
            if (orderChanged) {
                const reordered = (session.exercises || []).map((localEx, i) => {
                    const remoteEx = findRemoteExercise(localEx, i);
                    return remoteEx ? { id: remoteEx.id, order: i } : null;
                }).filter(Boolean);
                await API.enqueueRequest('PATCH', `/workouts/sessions/${response.id}`, { exercises: reordered }, token, { prepend: true });
            }

            console.log(`[Workouts] Local session "${session.key}" synced to session ${response.id}`);
            window.dispatchEvent(new CustomEvent('mylofi:local-session-synced', {
                detail: { sessionId: response.id },
            }));
        }

        if (!(await API.readQueue()).some(queued => queued.offlineSessionKey === session.key)) {
            this.clearLocalSession();
            // The session now lives on the server: drop the local recovery copies
            // so recoverCompletedSessions() does not upload it a second time.
            try {
                localStorage.removeItem(`completed_session_${session.key}`);
                localStorage.removeItem(`session_${session.key}`);
            } catch (e) {
                console.warn('[Workouts] Failed to clear local recovery copies:', e);
            }
        }
    },

    async startLocalSessionFromTemplate(app, template, createEndpoint) {
        const session = this.buildLocalSessionFromTemplate(template);
        // Flag that a server-side creation request is queued for this session:
        // once it syncs, the placeholder in the completion request resolves to
        // the real id. Free-form (empty) sessions never set this.
        session.creationPending = true;
        this.saveLocalSession(session);

        // The failed POST that brought us here was already queued by the API
        // layer. Enqueueing it again created two server sessions for one tap
        // (and one orphan ACTIVE row). Claim the existing item when present.
        const pending = await API.readQueue().catch(() => []);
        const alreadyQueued = [...pending]
            .reverse()
            .find((item) => item.method === 'POST'
                && item.endpoint === createEndpoint
                && !item.offlineSessionKey);

        if (alreadyQueued) {
            await API.markQueuedRequest('POST', createEndpoint, {
                offlineSessionKey: session.key,
                isSessionCreation: true,
            });
        } else {
            await API.enqueueRequest(
                'POST',
                createEndpoint,
                {},  // Empty body - server creates from template
                app?.state?.tokens?.access || null,
                {
                    offlineSessionKey: session.key,
                    isSessionCreation: true,
                    prepend: false,
                }
            );
        }

        app?.showToast(OFFLINE_START_MESSAGE, 'info');
        return session;
    },

    /**
     * Pull every live value off the rendered set rows and update the in-memory
     * session so a completion request (or its failure) always carries what the
     * coach actually typed. Without this, a network failure after the DOM was
     * edited would leave the local cache holding stale or zeroed tonnage.
     * 
     * @param {HTMLElement|null} container - Optional workout container to scope the query.
     *   Defaults to the workout carousel/screen container.
     */
    syncSessionFromDOM(container) {
        if (!this.currentSession) return;

        // Default to the workout screen container if not provided
        const root = container || document.getElementById('carousel') || document.querySelector('.workout-carousel') || document;

        // Get exercise cards ONLY from the workout container. The tracker circles
        // also carry data-exercise-id, so scope to the card class.
        const exerciseCards = root.querySelectorAll('.workout-card[data-exercise-id]');
        const newExercises = [];
        const seenSetIds = new Set();

        exerciseCards.forEach(card => {
            const exId = card.dataset.exerciseId;
            const nameEl = card.querySelector('[data-exercise-name]') || card.querySelector('h3, h4');
            const name = nameEl?.textContent?.trim() || '';

            // Find existing exercise in session to get exercise_type and sets
            const existingEx = this.currentSession.exercises?.find(e => String(e.id) === String(exId));

            const setRows = card.querySelectorAll('.set-row[data-set-id]');
            const sets = [];

            setRows.forEach(row => {
                const setId = parseInt(row.dataset.setId, 10);
                if (isNaN(setId)) return;

                // Deduplicate: skip if we've already processed this setId
                if (seenSetIds.has(setId)) return;
                seenSetIds.add(setId);

                const weightInput = row.querySelector('[data-field="weight"]');
                const repsInput = row.querySelector('[data-field="reps"]');
                const durationInput = row.querySelector('[data-field="duration"]');
                const distanceInput = row.querySelector('[data-field="distance"]');
                const inclineInput = row.querySelector('[data-field="incline"]');
                const resistanceInput = row.querySelector('[data-field="resistance"]');
                const caloriesInput = row.querySelector('[data-field="calories"]');
                const heartRateInput = row.querySelector('[data-field="heart_rate"]');
                const toggleBtn = row.querySelector('[data-action="toggle-set"]');

                const weight_kg = weightInput ? parseFloat(weightInput.value) : null;
                const reps = repsInput ? parseInt(repsInput.value, 10) : null;
                // The row stores minutes or seconds (data-duration-unit) and
                // kilometres; the model stores seconds and metres.
                const durationUnit = durationInput?.dataset?.durationUnit || 'minutes';
                const durationValue = durationInput ? parseFloat(durationInput.value) : null;
                const distanceKm = distanceInput ? parseFloat(distanceInput.value) : null;
                const duration_seconds = durationValue > 0
                    ? Math.round(durationUnit === 'seconds' ? durationValue : durationValue * 60)
                    : null;
                const distance_m = distanceKm > 0 ? Math.round(distanceKm * 1000) : null;
                const incline_percent = inclineInput && inclineInput.value !== '' ? parseFloat(inclineInput.value) : null;
                const resistance_level = resistanceInput && resistanceInput.value !== '' ? parseInt(resistanceInput.value, 10) : null;
                const calories = caloriesInput && caloriesInput.value !== '' ? parseInt(caloriesInput.value, 10) : null;
                const avg_heart_rate = heartRateInput && heartRateInput.value !== '' ? parseInt(heartRateInput.value, 10) : null;
                // Completion is an explicit user action (the toggle button).
                // Pre-filled values copied from history must never mark a set
                // completed on their own, otherwise finishing an untouched
                // workout writes every planned set as done.
                const is_completed = toggleBtn?.dataset.completed === 'true';

                // Find existing set in session to preserve set_number, exercise_id, rest_seconds, etc.
                let existingSet = null;
                if (existingEx?.sets) {
                    existingSet = existingEx.sets.find(s => s.id === setId);
                }

                // Merge DOM values into existing set (preserving set_number, exercise_id, rest_seconds, etc.)
                const mergedSet = existingSet ? { ...existingSet } : { id: setId };
                mergedSet.weight_kg = weight_kg;
                mergedSet.reps = reps;
                mergedSet.duration_seconds = duration_seconds;
                mergedSet.distance_m = distance_m;
                mergedSet.incline_percent = incline_percent;
                mergedSet.resistance_level = resistance_level;
                mergedSet.calories = calories;
                mergedSet.avg_heart_rate = avg_heart_rate;
                mergedSet.is_completed = is_completed;

                sets.push(mergedSet);
            });

            if (sets.length > 0) {
                newExercises.push({
                    id: existingEx?.id || exId,
                    catalog_id: existingEx?.catalog_id ?? null,
                    name: existingEx?.name || name,
                    order: existingEx?.order || newExercises.length,
                    notes: existingEx?.notes,
                    sets,
                    exercise_type: existingEx?.exercise_type || 'weight_reps',
                    equipment: existingEx?.equipment ?? null,
                    muscle_targets: existingEx?.muscle_targets || [],
                    muscle_targets_json: existingEx?.muscle_targets_json ?? null,
                    rest_seconds: existingEx?.rest_seconds ?? null,
                    superset_group: existingEx?.superset_group ?? null,
                    substituted_for_id: existingEx?.substituted_for_id ?? null,
                    substitution_request_id: existingEx?.substitution_request_id ?? null,
                });
            }
        });

        if (newExercises.length > 0) {
            this.currentSession.exercises = newExercises;
        }

        // Persist to localStorage so the values survive a refresh even when the
        // session lives on the server (cache it under the same key for simplicity),
        // plus a session-specific key so server-session data is never clobbered by
        // the local-only session slot.
        try {
            localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(this.currentSession));
            const sessionId = this.currentSession.isLocal ? this.currentSession.key : String(this.currentSession.id);
            if (sessionId) {
                localStorage.setItem(`session_${sessionId}`, JSON.stringify(this.currentSession));
            }
        } catch (error) {
            console.error('[Workouts] Failed to persist synced session:', error);
        }
    },

    completeLocalSession(app) {
        const session = this.getActiveLocalSession();
        if (!session) return false;
        // Server sessions are cached under LOCAL_SESSION_KEY too, so guard the
        // local-only completion path: otherwise a server session (e.g. 408) is
        // hijacked here and never POSTed to /sessions/<id>/complete.
        if (!this.isLocalSession(session)) {
            console.debug('[Workouts] completeLocalSession skipped: server session');
            return false;
        }
        // Mirror the DOM into the local session before enqueueing the completion
        // request, so offline completions carry the real tonnage.
        if (this.currentSession && this.currentSession.key === session.key) {
            session.exercises = this.currentSession.exercises;
        }

        // Validate: free-form workout must have at least one exercise
        if (!session.exercises || session.exercises.length === 0) {
            app?.showToast('Добавьте хотя бы одно упражнение перед завершением', 'error');
            return false;
        }

        const token = app?.state?.tokens?.access || null;
        session.status = 'completed';
        session.completed_at = new Date().toISOString();
        session.duration_seconds = this.getElapsedSeconds(session);

        // Save as active session (for immediate UI)
        this.saveLocalSession(session);

        // ALSO persist as completed session for recovery/sync to server
        this.persistCompletedSessionLocally(session.key, session);

        // If session creation already failed, the placeholder can never resolve to
        // a real server id, so enqueueing the completion would only produce a 422.
        // The session is still closed locally (and persisted) regardless.
        if (!session.createFailed) {
            if (session.creationPending) {
                // Template-backed workout: a creation request is queued ahead of
                // this one and will assign the real session id, so the
                // placeholder in the completion request resolves on replay.
                API.enqueueRequest(
                    'POST',
                    `/workouts/sessions/${LOCAL_SESSION_PLACEHOLDER}/complete`,
                    // The workout was timed here, and the server only sees it when
                    // the queue is flushed - by then every set carries the same
                    // second, so the length of the session has to travel with the
                    // request.
                    { duration_seconds: session.duration_seconds },
                    token,
                    { offlineSessionKey: session.key }
                );
            } else {
                // Free-form workout: there is no server session to complete, so a
                // `__local_session__/complete` placeholder could never resolve to
                // a real id - it would sit pending forever and block every later
                // queued mutation behind it. Send the whole session through
                // sync-offline instead: one call that creates and completes it
                // server-side, with no placeholder to resolve.
                API.enqueueRequest(
                    'POST',
                    '/workouts/sessions/sync-offline',
                    this.buildOfflineSyncPayload(session),
                    token,
                    { offlineSessionKey: session.key }
                );
            }
        }
        app?.showToast(OFFLINE_COMPLETE_MESSAGE, 'info');
        return true;
    },

    cancelLocalSession(app) {
        const session = this.getActiveLocalSession();
        if (!session) return false;
        if (!this.isLocalSession(session)) return false;
        const token = app?.state?.tokens?.access || null;
        session.status = 'cancelled';
        this.saveLocalSession(session);
        API.enqueueRequest(
            'POST',
            `/workouts/sessions/${LOCAL_SESSION_PLACEHOLDER}/cancel`,
            null,
            token,
            { offlineSessionKey: session.key }
        );
        return true;
    },
};
