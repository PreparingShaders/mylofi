/**
 * AI coach: pre-session plan, post-session analysis and the verdict modal.
 *
 * Methods are mixed into the `Workouts` singleton, so `this` and shared state
 * (aiPlan, currentSession, recentSessions) resolve exactly as before.
 */
import { API, AI_PREVIEW_TIMEOUT_MS } from '../api.js';
import { Components } from '../components.js';
import { Camera } from '../camera.js';
import { OFFLINE_COMPLETE_MESSAGE } from './constants.js';

// The coach answers at the two ends of a session and both calls are refused
// offline: the plan is wanted before the first set and the verdict right after
// the last one, and neither is worth a queued request the user would read hours
// later. The offline queue stays for what the user typed.
const AI_OFFLINE_MESSAGE = 'ИИ-тренер работает только с подключением к интернету';
// Shown when the plan is asked for and does not arrive. The workout continues
// either way: a plan is an addition to a session, never a condition for it.
const AI_PLAN_UNAVAILABLE_MESSAGE = 'Подсказки ИИ на тренировку недоступны, тренировка без них';
// Shown inside the AI advice panel while the plan is still arriving (or has not
// been requested yet) so the tab is never silently empty.
const AI_PLAN_LOADING_MESSAGE = 'Подсказки ИИ на тренировку загружаются...';
// One verdict ask per workout per half minute. The weekly allowance is spent
// by the server; this keeps a thumb held down on the trigger from asking
// again while the answer may still be on its way.
const AI_ANALYSIS_COOLDOWN_MS = 30000;
const AI_COOLDOWN_MESSAGE = 'Подождите перед повторным запросом';

export const aiMethods = {
    async loadAiPlan(app, body) {
        if (window.App?.state?.isOnline === false || navigator.onLine === false) {
            app.showToast(AI_OFFLINE_MESSAGE, 'info');
            return null;
        }
        try {
            const payload = await API.postImmediate('/ai/workout-preview', body, app.state.tokens.access, AI_PREVIEW_TIMEOUT_MS);
            if (payload?.available) {
                this.persistAiPlan(payload.session_id || body?.session_id, payload);
                return payload;
            }
            console.warn('[Workouts] AI plan not available:', payload?.reason || AI_PLAN_UNAVAILABLE_MESSAGE);
            return null;
        } catch (err) {
            // Never surfaced as an error toast: the workout is what the user came
            // for, and a plan that did not arrive is not a failure.
            console.warn('[Workouts] AI plan failed:', err);
            return null;
        }
    },

    /**
     * Ensure AI plan is loaded for the given session. Idempotent — if the plan
     * is already in memory for this session, returns immediately. Otherwise
     * fetches from the backend and caches it.
     */
    async ensureAiPlanLoaded(app, sessionId) {
        // Force reload if aiPlan is not loaded, or if it's for a different session,
        // or if it was previously marked as unavailable (available === false)
        const shouldFetch = !this.aiPlan
            || this.aiPlan.sessionId !== sessionId
            || this.aiPlan.available === false;
        if (!shouldFetch) return this.aiPlan;
        if (!navigator.onLine || app.state?.isOnline === false) return null;
        this._aiPlanLoadingFor = String(sessionId);
        try {
            const plan = await this.loadAiPlan(app, { session_id: sessionId });
            if (plan) {
                this.aiPlan = { ...plan, sessionId };
                this.persistAiPlan(sessionId, this.aiPlan);
            }
            return this.aiPlan;
        } catch (err) {
            console.warn('[Workouts] AI plan fetch on tab switch failed:', err);
            return null;
        } finally {
            if (this._aiPlanLoadingFor === String(sessionId)) this._aiPlanLoadingFor = null;
        }
    },

    /**
     * Starts a template's session with the coach's plan already in hand.
     *
     * The start endpoint is called with `with_ai_plan=true`, which enqueues a
     * background task that generates and stores the plan on the session. The plan
     * is fetched in parallel from the preview endpoint, which reads the stored
     * plan if it is already available (or generates it on demand). The plan is
     * awaited only as far as the screen is: a plan that fails costs the badges,
     * never the workout. The offline branch falls back to the local session
     * exactly like the plain start - the plan needs a connection, the session
     * does not.
     */
    async startTemplateWithAi(container, app, templateId, btn) {
        if (isNaN(templateId) || templateId == null) return;
        if (this.isGeneratingPreview) return;
        this.isGeneratingPreview = true;
        if (btn) btn.disabled = true;
        const token = app.state.tokens.access;
        const startEndpoint = `/workouts/templates/${templateId}/start`;

        const overlayState = Camera.showLoadingOverlay(document.body, Camera.workoutHints);

        const sessionPromise = API.post(startEndpoint, { with_ai_plan: true }, token);

        try {
            const session = await sessionPromise;
            const sessionId = session.id;
            Camera.markLoadingComplete(overlayState.overlay);
            await new Promise(r => setTimeout(r, 500));
            Camera.hideLoadingOverlay(overlayState);
            // Render workout screen immediately without waiting for AI plan
            await this.renderWorkoutScreen(container, app, sessionId);
            let planApplied = false;
            const applyPlan = (plan) => {
                if (planApplied) return;
                planApplied = true;
                this.aiPlan = plan ? { ...plan, sessionId } : null;
                if (this.aiPlan) this.persistAiPlan(sessionId, this.aiPlan);
                this.updateAiPlanBadges(container);
            };
            // Listen for the plan over WebSocket; the polling below is the fallback
            // when the socket is not connected or the message is missed.
            let wsCleanup = null;
            const wsHandler = (payload) => {
                if (payload?.session_id === sessionId) {
                    if (wsCleanup) wsCleanup();
                    applyPlan(payload.plan);
                    planApplied = true;
                }
            };
            await app.waitForRealtimeConnected(3000);
            if (app.realtime) {
                wsCleanup = app.realtime.on('workout_plan_ready', wsHandler);
            }
            // Load AI plan in background and update badges reactively (polling fallback)
            this.loadAiPlan(app, { session_id: sessionId, template_id: templateId, name: session.name })
                .then(plan => {
                    if (wsCleanup) wsCleanup();
                    applyPlan(plan);
                })
                .catch(err => {
                    if (wsCleanup) wsCleanup();
                    console.warn('[Workouts] AI plan background load failed:', err);
                });
        } catch (err) {
            console.error('[Workouts] Start with AI error:', err);
            Camera.hideLoadingOverlay(overlayState);
            app.showToast(err?.message || 'Ошибка запуска', 'error');
            await this.render(container, app);
        } finally {
            this.isGeneratingPreview = false;
            if (btn) btn.disabled = false;
        }
    },

    /**
     * The coach's plan for one exercise card, matched by name the way the server matched
     * it: session exercises are free-text names, so the comparison trims and folds
     * case rather than testing equality.
     */
    findAiPlanFor(exerciseName) {
        const wanted = String(exerciseName || '').trim().toLowerCase();
        if (!wanted || !this.aiPlan) return null;
        return (this.aiPlan.recommendations || [])
            .find(r => String(r?.name || '').trim().toLowerCase() === wanted) || null;
    },

    /**
     * Inject AI plan badges into the currently rendered workout screen once
     * they arrive. Looks for exercise cards and updates their badges inside
     * the collapsible .ai-analysis-content block.
     */
    updateAiPlanBadges(container, session = null) {
        if (!container) return;
        const activeSession = session || this.currentSession || null;
        const isLocal = activeSession ? this.isLocalSession(activeSession) : false;
        const sessionStatus = activeSession?.ai_plan_status;
        const activeKey = String(activeSession?.id || activeSession?.key || '');
        const planLoading = !isLocal && (
            sessionStatus === 'pending'
            || (!this.aiPlan && this._aiPlanLoadingFor === activeKey)
        );

        container.querySelectorAll('.workout-card[data-exercise-id]').forEach(card => {
            const nameEl = card.querySelector('.workout-card__title') || card.querySelector('h3');
            const name = nameEl?.textContent || '';
            const rec = this.findAiPlanFor(name);
            const badgeEl = card.querySelector('[data-ai-badge]');
            const chipEl = card.querySelector('.exercise-module__ai');
            const tipEl = card.querySelector('[data-ai-tip]');
            const tipTextEl = tipEl?.querySelector('[data-ai-tip-text]');

            if (rec) {
                const weight = Number(rec.weight_kg) > 0 ? rec.weight_kg : null;
                const reps = rec.reps ? String(rec.reps) : '';
                const sets = rec.sets ? String(rec.sets) : '';
                let badgeText = '—';
                if (weight && reps) badgeText = `${weight} кг × ${reps}`;
                else if (sets && reps) badgeText = `${sets} × ${reps}`;
                else if (reps) badgeText = `${reps} повт.`;

                if (badgeEl) badgeEl.textContent = badgeText;

                const focus = typeof rec.focus === 'string' ? rec.focus.trim() : '';
                const motivation = typeof rec.motivation === 'string' ? rec.motivation.trim() : '';
                const tip = focus || motivation;
                if (tipEl && tipTextEl) {
                    tipTextEl.textContent = tip;
                    tipEl.hidden = !tip;
                    tipEl.title = [focus, motivation].filter(Boolean).join(' · ');
                }
                chipEl?.classList.remove('is-unavailable');
                chipEl?.removeAttribute('title');
            } else {
                if (badgeEl) badgeEl.textContent = planLoading ? '…' : '—';
                if (tipEl) tipEl.hidden = true;
                if (chipEl) {
                    chipEl.classList.toggle('is-unavailable', !planLoading);
                    if (isLocal) {
                        chipEl.title = 'Подсказки ИИ на тренировку появятся после синхронизации';
                    } else if (!planLoading) {
                        chipEl.title = AI_PLAN_UNAVAILABLE_MESSAGE;
                    } else {
                        chipEl.removeAttribute('title');
                    }
                }
            }
        });
    },

    /** The stored verdict of a session, or null when there is none to read. */
    async loadAiAnalysis(app, sessionId, { quiet = true } = {}) {
        const id = parseInt(sessionId);
        if (isNaN(id)) return null;
        // The cached verdict is shown first so the screen is never empty after a
        // background resume or a reconnect; the network read that follows
        // refreshes it and re-caches the result.
        let cached = null;
        if (app.state?.isOnline !== false && navigator.onLine !== false) {
            cached = this.restoreAiAnalysis(id);
        }
        try {
            const payload = await API.get(`/ai/workout-summary/${id}`, app.state.tokens.access);
            if (payload) this.persistAiAnalysis(id, payload);
            return payload || cached;
        } catch (err) {
            console.warn('[Workouts] AI analysis read failed:', err);
            if (!quiet) app.showToast(err?.message || 'Не удалось загрузить разбор', 'error');
            return cached;
        }
    },

    /**
     * Ask the model for the verdict on a finished session.
     *
     * The trigger disables itself for the duration so a second tap cannot
     * spend the weekly allowance twice, and a per-session cooldown refuses
     * any ask that follows the last one within half a minute. The answer
     * is never treated as an error: `available: false` carries the reason
     * - a spent quota, a session without weighted sets, a model that
     * failed - and the card shows that line instead.
     *
     * `rerender` is called with the payload so the caller can swap the card
     * in place rather than reloading the screen underneath the user.
     */
    async analyzeWorkout(app, sessionId, { force = false, notes = null, rerender = null } = {}) {
        const id = parseInt(sessionId);
        if (isNaN(id)) return null;
        if (this._aiAnalysisLoading) return null;
        if (window.App?.state?.isOnline === false || navigator.onLine === false) {
            app.showToast(AI_OFFLINE_MESSAGE, 'info');
            return null;
        }

        const now = Date.now();
        const lastAt = this._aiAnalysisCooldowns.get(id) || 0;
        if (now - lastAt < AI_ANALYSIS_COOLDOWN_MS) {
            const secondsLeft = Math.ceil((AI_ANALYSIS_COOLDOWN_MS - (now - lastAt)) / 1000);
            app.showToast(`${AI_COOLDOWN_MESSAGE} (ещё ${secondsLeft} сек)`, 'info');
            return null;
        }

        this._aiAnalysisLoading = true;
        this._aiAnalysisCooldowns.set(id, now);
        try {
            const payload = await API.postImmediate(
                `/ai/workout-summary/${id}`,
                { notes, force },
                app.state.tokens.access
            );
            // A verdict that was just written invalidates the cached read of it.
            API.invalidateReadCache(`/ai/workout-summary/${id}`);
            if (payload?.available) {
                this.persistAiAnalysis(id, payload);
                app.showToast(force ? 'Разбор пересчитан' : 'Тренировка разобрана', 'success');
            } else {
                app.showToast(payload?.reason || 'Не удалось разобрать тренировку', 'info');
            }
            if (rerender) rerender(payload);
            return payload;
        } catch (err) {
            console.error('[Workouts] AI analysis failed:', err);
            app.showToast(err?.offlineQueued ? AI_OFFLINE_MESSAGE : (err?.message || 'Не удалось разобрать тренировку'), 'error');
            return null;
        } finally {
            this._aiAnalysisLoading = false;
        }
    },

    /**
     * Poll for AI plan when status is pending (fallback when WS not available)
     */
    async pollForAiPlan(app, sessionId, container = null, { maxAttempts = 15, intervalMs = 3000 } = {}) {
        if (window.App?.state?.isOnline === false || navigator.onLine === false) {
            return null;
        }
        if (this.isLocalSession && this.isLocalSession({ isLocal: String(sessionId).startsWith('local-') })) {
            return null;
        }
        
        // Clear any existing poll timer
        if (this._aiPlanPollTimer) {
            clearTimeout(this._aiPlanPollTimer);
            this._aiPlanPollTimer = null;
        }

        for (let attempt = 0; attempt < maxAttempts; attempt++) {
            try {
                const plan = await this.loadAiPlan(app, { session_id: sessionId });
                if (plan) {
                    this.aiPlan = { ...plan, sessionId };
                    this.persistAiPlan(sessionId, this.aiPlan);
                    if (container) {
                        this.updateAiPlanBadges(container);
                    }
                    return plan;
                }
            } catch (err) {
                console.warn(`[Workouts] AI plan poll attempt ${attempt + 1} failed:`, err);
            }
            
            if (attempt < maxAttempts - 1) {
                // Use a cancellable timer instead of await setTimeout
                await new Promise(resolve => {
                    this._aiPlanPollTimer = setTimeout(resolve, intervalMs);
                });
                this._aiPlanPollTimer = null;
            }
        }
        return null;
    },

    /**
     * Cancel any in-flight AI plan polling.
     */
    cancelAiPlanPoll() {
        if (this._aiPlanPollTimer) {
            clearTimeout(this._aiPlanPollTimer);
            this._aiPlanPollTimer = null;
        }
    },

    /**
     * If the workout came from a template and the user added, removed or
     * reordered sets, give them a chance to save the structure back to the
     * template before the session is closed.
     * For free-form workouts (no template_id), offer to save as a NEW template.
     * Returns true when the user chose to update/create template (or there was nothing to update), so the
     * caller can proceed with normal completion.
     */
    async promptTemplateUpdateIfNeeded(app, session) {
        if (!session) {
            console.warn('[Workouts] promptTemplateUpdateIfNeeded called with null session');
            return true;
        }
        if (!this.exercisesModified) {
            return true;
        }

        // Ensure we have latest exercises from DOM for server sessions
        if (!session.isLocal) {
            const workoutContainer = document.getElementById('carousel') || document.querySelector('.workout-carousel');
            this.syncSessionFromDOM(workoutContainer);
        }

        // Validate session has exercises
        if (!session.exercises || session.exercises.length === 0) {
            app.showToast('Нет упражнений для сохранения в шаблон', 'error');
            return true;
        }

        const hasTemplateId = !!session.template_id;
        const title = hasTemplateId ? 'Состав подходов изменен' : 'Сохранить тренировку как шаблон?';
        const message = hasTemplateId
            ? 'Вы изменяли структуру подходов. Сохранить новую схему в шаблон?'
            : 'Эта тренировка не привязана к шаблону. Сохранить её как новый шаблон для повторного использования?';
        const confirmText = hasTemplateId ? 'Обновить шаблон' : 'Сохранить как шаблон';

        const updated = await Components.confirmModal({
            title,
            message,
            confirmText,
            confirmClass: 'bg-primary-600 hover:bg-primary-700 text-white dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 font-semibold shadow-md',
            cancelText: hasTemplateId ? 'Только для этой тренировки' : 'Не сохранять',
        });

        if (!updated) return true;

        // Build exercises payload from current session
        const exercises = session.exercises.map(ex => {
            const firstSet = ex.sets?.[0];
            const completedSet = ex.sets?.find(s => s.is_completed && s.reps !== null && s.reps !== undefined);
            const useSet = completedSet || firstSet;
            return {
                name: ex.name,
                order: ex.order ?? 0,
                target_sets: ex.sets?.length ?? 3,
                target_reps: useSet?.reps ?? useSet?.target_reps ?? 10,
                target_weight_kg: useSet?.weight_kg ?? firstSet?.target_weight_kg ?? null,
                rest_seconds: useSet?.rest_seconds ?? firstSet?.rest_seconds ?? 90,
                notes: ex.notes ?? null,
            };
        });

        try {
            if (hasTemplateId) {
                // Update existing template
                await API.patch(
                    `/workouts/templates/${session.template_id}`,
                    { exercises },
                    app.state.tokens.access,
                );
                app.showToast('Шаблон обновлён', 'success');
            } else {
                // Create NEW template from free-form workout
                const templateName = session.name || 'Моя тренировка';
                const resp = await API.post('/workouts/templates', { name: templateName, exercises }, app.state.tokens.access);
                app.showToast(`Шаблон "${templateName}" сохранён`, 'success');
            }
        } catch (e) {
            app.showToast(e?.offlineQueued ? 'Сохранится при появлении связи' : (e.message || 'Ошибка сохранения'), e?.offlineQueued ? 'info' : 'error');
        }
        return true;
    },

/**
     * Finish a session and have the coach read it, in one press.
     *
     * The workout is completed first and on its own terms: if the completion
     * fails, or the session was started offline and has no server id yet, the
     * analysis is skipped and the plain flow takes over - a verdict is never
     * worth a lost workout. Only after the session is safely stored is the
     * cascade asked, and its answer is a modal over the dashboard rather than a
     * second screen.
     */
    async completeWorkoutWithAi(app, event) {
        app.state.completingWorkout = true;
        const sessionKey = event.target.closest('[data-session-id]')?.dataset.sessionId;
        const sessionId = parseInt(sessionKey, 10);

        // A session started offline lives in localStorage until it syncs, so it
        // has no id the coach could read. Say so instead of completing silently.
        if (isNaN(sessionId)) {
            app.showToast('ИИ-разбор недоступен: тренировка ещё не синхронизирована', 'info');
            app.state.completingWorkout = false;
            await app.handleCompleteWorkout(event);
            return;
        }
        if (window.App?.state?.isOnline === false || navigator.onLine === false) {
            app.showToast(AI_OFFLINE_MESSAGE, 'info');
            app.state.completingWorkout = false;
            await app.handleCompleteWorkout(event);
            return;
        }

        if (!await Components.confirmModal({
            title: 'Завершить и разобрать с ИИ?',
            message: 'Тренировка будет закрыта, а ИИ-тренер разберёт её и покажет вердикт. На Free это один разбор в 7 дней.',
            confirmText: 'Завершить и разобрать',
            confirmClass: 'bg-primary-600 hover:bg-primary-700 text-white dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 font-semibold shadow-md',
            cancelText: 'Назад'
         })) {
            app.state.completingWorkout = false;
            return;
        }

        // Save session reference BEFORE clearing state
        const sessionToComplete = this.currentSession;

        // Мгновенный сброс активной сессии — плашка «Активная тренировка»
        // должна исчезнуть сразу после клика, не дожидаясь ответа сервера.
        Workouts.markSessionClosedLocally(sessionId);

        // Sync DOM to session BEFORE clearing state
        const workoutContainer = document.getElementById('carousel') || document.querySelector('.workout-carousel');
        this.syncSessionFromDOM(workoutContainer);

        // Prompt for template update BEFORE clearing session state
        await this.promptTemplateUpdateIfNeeded(app, sessionToComplete);

        await Workouts.clearActiveSessionState(app);

        // Persist any in-flight rest timer so its elapsed seconds are recorded
        // on the previous set before the session closes for analysis.
        await this.stopAndSaveRestTimer();

        // The coach reads the completed sets, so every typed value goes out
        // before the session closes. Sync the DOM first so both the PATCH
        // requests and the completion request carry the same data, and so a
        // network failure still leaves the local cache populated.
        // (Already synced above before clearing state)
        await app.flushPendingSetEdits();

        const durationSeconds = this.sessionStartTimestamp
            ? Math.max(0, Math.floor((Date.now() - this.sessionStartTimestamp) / 1000))
            : null;

// The verdict takes tens of seconds, so the button says what is actually
        // happening instead of looking already finished. Every path below
        // re-renders the screen, which is what puts the button back.
        const button = event.target.closest('[data-action="complete-workout-ai"]');
        const resetButton = () => {
            if (button) {
                button.disabled = false;
                button.classList.remove('opacity-70', 'cursor-wait');
                button.innerHTML = `
                    <svg class="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/>
                    </svg>
                    <span>Завершить и разобрать с ИИ</span>
                `;
            }
        };

        if (button) {
            button.disabled = true;
            button.classList.add('opacity-70', 'cursor-wait');
            button.innerHTML = `
                <span class="btn-spinner" aria-hidden="true"></span>
                <span>ИИ анализирует тренировку...</span>
            `;
        }

        try {
            // Ensure fresh token before the completion call
            await app.ensureFreshToken();
            const resp = await API.post(
                `/workouts/sessions/${sessionId}/complete`,
                { with_ai_analysis: true, duration_seconds: durationSeconds },
                app.state.tokens.access,
            );
            console.log('[completeWorkoutWithAi] Complete endpoint response:', resp);
        } catch (err) {
            console.error('[Workouts] Complete with AI failed:', err);
            // Use saved session reference since currentSession is now null
            if (err?.offlineQueued) {
                // Мгновенно сбрасываем активную сессию — не ждём сохранения.
                Workouts.clearActiveSessionState(app);
                await Workouts.persistCompletedSessionLocally(sessionId, sessionToComplete);
                app.showToast(OFFLINE_COMPLETE_MESSAGE, 'info');
                await app.returnToWorkoutsHome();
                app.state.completingWorkout = false;
                resetButton();
                return;
            }
            if (err?.isNetworkError) {
                // Мгновенно сбрасываем активную сессию — пользователь должен сразу увидеть чистый экран.
                Workouts.clearActiveSessionState(app);
                await Workouts.persistCompletedSessionLocally(sessionId, sessionToComplete);
                // Enqueue the completion request so it is retried when the connection returns
                const token = app.state.tokens.access;
                API.enqueueRequest(
                    'POST',
                    `/workouts/sessions/${sessionId}/complete`,
                    { with_ai_analysis: true, duration_seconds: durationSeconds },
                    token,
                    { offlineSessionKey: null }
                );
                app.showToast(OFFLINE_COMPLETE_MESSAGE, 'info');
                await app.returnToWorkoutsHome();
                app.state.completingWorkout = false;
                resetButton();
                return;
            }
            const msg = err?.status === 401
                ? 'Сессия истекла. Проверьте подключение и войдите снова.'
                : err?.status === 404
                ? 'Тренировка не найдена на сервере.'
                : (err?.message || 'Ошибка завершения тренировки');
            app.showToast(msg, 'error');
            Workouts.clearActiveSessionState(app);
            app.state.completingWorkout = false;
            resetButton();
            return;
        } finally {
            // Button is reset in finally to ensure it happens even if
            // renderHistoryDetail throws or navigation occurs
            resetButton();
        }

        app.showToast('Тренировка завершена! ИИ-тренер формирует разбор в истории.', 'success');

        Workouts.clearActiveSessionState(app);
        app.state.completingWorkout = false;
        await app.openWorkoutRoute({ view: 'history-detail', id: sessionId });
    },

    /**
     * The verdict on its own, right after the last set: a modal over the app so
     * the read is immediate and the workout screen underneath is untouched. The
     * same card is rendered inline in the history, so there is one card and one
     * breakdown.
     *
     * It opens the way every other modal in the app opens - backdrop fading in,
     * panel scaling up from 95% - and closes the same way, so the verdict that
     * the user waited for lands as the app's own surface rather than as a sheet
     * that just appears.
     */
    showAiSummaryModal(app, payload, { title = 'Разбор тренировки' } = {}) {
        const modal = document.createElement('div');
        modal.className = 'fixed inset-0 z-50 flex items-end sm:items-center justify-center modal-backdrop pointer-events-auto opacity-0 transition-opacity duration-200';
        modal.innerHTML = `
            <div data-ai-summary-panel class="glass-strong rounded-t-3xl sm:rounded-3xl p-5 w-full sm:max-w-md max-h-[85vh] overflow-y-auto transform transition-all duration-200 scale-95 opacity-0">
                <div class="flex justify-between items-center mb-3">
                    <h3 class="text-lg font-bold truncate">${this.escapeHtml(title)}</h3>
                    <button type="button" data-action="close-ai-summary" class="text-surface-500 hover:text-surface-900 dark:text-surface-400 p-1" aria-label="Закрыть">✕</button>
                </div>
                <div id="ai-summary-card">
                    ${Components.aiWorkoutCard(payload, { title: 'Разбор от ИИ-тренера' })}
                </div>
            </div>
        `;
        const panel = modal.querySelector('[data-ai-summary-panel]');

        let settled = false;
        const close = () => {
            if (settled) return;
            settled = true;
            document.removeEventListener('keydown', onKeydown);
            // Same exit as confirmModal: reverse the entrance, then drop the node
            // once the transition has finished, so the panel does not vanish
            // mid-animation.
            modal.classList.remove('opacity-100');
            panel.classList.remove('scale-100', 'opacity-100');
            panel.classList.add('scale-95', 'opacity-0');
            setTimeout(() => modal.remove(), 200);
        };
        const onKeydown = (e) => {
            if (e.key === 'Escape') close();
        };

        modal.addEventListener('click', (e) => {
            if (e.target === modal) close();
        });
        modal.querySelector('[data-action="close-ai-summary"]').addEventListener('click', close);
        document.addEventListener('keydown', onKeydown);
        (document.getElementById('modals') || document.body).appendChild(modal);
        requestAnimationFrame(() => {
            modal.classList.add('opacity-100');
            panel.classList.remove('scale-95', 'opacity-0');
            panel.classList.add('scale-100', 'opacity-100');
        });
        return modal;
    },
};
