/**
 * Global action router and the workout/AI actions it dispatches: the
 * `data-action` switch, the AI Synergy launch sheet and re-analysis, the auth
 * modal bridge, set toggling, completing/cancelling a workout and flushing
 * pending set edits.
 *
 * Methods are mixed into the `App` singleton, so `this.state` and the sibling
 * helpers resolve exactly as before.
 */
import { API } from '../api.js';
import { Components } from '../components.js';
import { DB } from '../db.js';
import { Nutrition } from '../nutrition.js';
import { Profile } from '../profile.js';
import { clientTimezone } from '../utils.js';
import { Theme } from '../theme.js';
import { Workouts } from '../workouts.js';

const TOGGLE_BASE = 'flex-shrink-0 w-11 h-11 rounded-2xl text-xl font-bold transition-all flex items-center justify-center';
const TOGGLE_COMPLETED = 'bg-lime-400 text-zinc-950 border-lime-400 shadow-[0_0_12px_rgba(163,230,53,0.4)]';
const TOGGLE_UNCOMPLETED = 'glass text-surface-400 dark:text-surface-500';

export const actionMethods = {
    async handleAction(action, event) {
        console.log(`[App] Action: ${action}`);
        switch (action) {
            case 'show-auth':
                this.toggleLandingMenu(false);
                this.openAuthModal('login');
                break;
            case 'telegram-retry':
                await this.retryTelegramAuth();
                break;
            case 'telegram-create-link-code':
                await Profile.createTelegramLinkCode();
                break;
            case 'telegram-copy-link-code':
                await Profile.copyTelegramLinkCode();
                break;
            case 'telegram-unlink':
                await Profile.unlinkTelegram();
                break;
            case 'telegram-email-reset':
                Profile.resetTelegramEmailForm();
                break;
            case 'telegram-email-resend':
                await Profile.resendTelegramEmailCode();
                break;
            case 'show-register':
                this.toggleLandingMenu(false);
                this.openAuthModal('register');
                break;
            case 'close-auth-modal':
                this.closeAuthModal();
                break;
            case 'change-password':
                this.openAuthModal('forgot-password', { email: this.state.user?.email });
                break;
            case 'toggle-landing-menu':
                this.toggleLandingMenu();
                break;
            case 'close-landing-menu':
                this.toggleLandingMenu(false);
                break;
            case 'view-history':
                this.openWorkoutRoute({ view: 'history' });
                break;
            case 'back-to-workouts':
                // The user closed the workout on purpose: the resume handler
                // must not pull them back into it.
                this.state.workoutScreenDismissed = true;
                this.showPage('workouts');
                break;
            case 'show-build-workout':
                Workouts.showBuildWorkout(this);
                break;
            case 'resume-workout': {
                const sessionId = event.target.closest('[data-session-id]')?.dataset.sessionId;
                await Workouts.renderWorkoutScreen(this.elements.pageContent, this, sessionId ? parseInt(sessionId) : null);
                break;
            }
            case 'toggle-set':
                await this.handleToggleSet(event);
                break;
            case 'complete-workout':
                await this.handleCompleteWorkout(event);
                break;
            case 'cancel-workout':
                await this.handleCancelWorkout(event);
                break;
            case 'close-build-workout':
                Workouts.closeBuildModal();
                break;
            case 'set-theme': {
                const option = event.target.closest('[data-action="set-theme"]');
                const mode = option?.dataset.theme;
                if (!mode) break;
                Theme.set(mode);
                this.updateThemeControls(mode);
                // The landing header has its own compact theme switcher; refresh
                // its highlight and the screenshot carousel immediately after
                // Theme.set() has flipped the `dark` class on <html>.
                this.applyLandingTheme();
                this.showToast(
                    mode === 'system' ? 'Тема: системная' : (mode === 'dark' ? 'Тема: тёмная' : 'Тема: светлая'),
                    'info'
                );
                break;
            }
            case 'logout': {
                // Logout wipes every user-scoped cache and the offline queue, so
                // ask first — especially when unsynced work would be lost.
                let pendingCount = 0;
                try {
                    const pending = await DB.getSyncQueuePending();
                    pendingCount = Array.isArray(pending) ? pending.length : 0;
                } catch (error) {
                    pendingCount = 0;
                }
                const confirmed = await Components.confirmModal({
                    title: 'Выйти из аккаунта?',
                    message: pendingCount > 0
                        ? `Есть несинхронизированные изменения (${pendingCount}). При выходе они будут потеряны без возможности восстановления.`
                        : 'Локальные данные этого аккаунта на устройстве будут очищены.',
                    confirmText: 'Выйти',
                    confirmClass: 'bg-red-600 hover:bg-red-700 text-white font-semibold',
                    cancelText: 'Остаться',
                });
                if (!confirmed) break;

                const logoutBtn = event?.target?.closest?.('[data-action="logout"]');
                if (logoutBtn) {
                    logoutBtn.disabled = true;
                    logoutBtn.classList.add('opacity-60', 'pointer-events-none');
                }
                // The refresh token is an HttpOnly cookie, so clearing memory
                // is not enough: ask the server to revoke the session and
                // delete the cookies. The flag covers the offline case.
                localStorage.setItem('logged_out', '1');
                try {
                    await API.post('/auth/logout', {}, null);
                } catch (error) {
                    console.warn('[App] Server logout failed; local session cleared:', error?.message);
                }
                // Remove this account's cached reads and unsynced writes, not
                // just the token: the next user on the device must not see
                // them, and a queued write must never be replayed with the
                // previous account's credentials.
                await this.clearLocalUserData();
                this.clearTokens();
                this.showScreen('landing');
                this.renderLanding();
                break;
            }
            case 'show-admin':
                this.showPage('admin');
                break;
            case 'edit-anthropometrics':
                Profile.openAnthropometricsModal();
                break;
            case 'open-ai-style-modal':
                Profile.openStyleModal();
                break;
            case 'close-ai-style-modal':
                Profile.closeStyleModal();
                break;
            case 'set-ai-persona':
                Profile.setPersona(
                    Profile.getStyleContainer(),
                    event.target.closest('[data-action="set-ai-persona"]')?.dataset.value
                );
                break;
            case 'save-ai-persona':
                await Profile.savePersona(Profile.getStyleContainer());
                break;
            case 'set-ai-address':
            case 'set-ai-length': {
                const target = event.target.closest('[data-action]');
                Profile.setManner(
                    Profile.getStyleContainer(),
                    action === 'set-ai-address' ? 'address' : 'length',
                    target?.dataset.value
                );
                break;
            }
            case 'reset-ai-tone':
                Profile.resetTone(Profile.getStyleContainer());
                break;
            case 'open-feedback-modal': {
                const category = event.target.closest('[data-action="open-feedback-modal"]')?.dataset.category || 'question';
                const isGuest = !this.state.tokens?.access;
                Profile.openFeedbackModal({ category, isGuest });
                break;
            }
            case 'close-feedback-modal':
                Profile.closeFeedbackModal();
                break;
            case 'submit-feedback':
                // The submit button carries data-action="submit-feedback" and is
                // therefore routed through this global router. Profile.submitFeedback
                // resolves its own modal and per-instance state from
                // Profile._feedbackModalState, so the router needs no payload.
                Profile.submitFeedback();
                break;
            case 'launch-ai-synergy':
                await this.launchAiSynergy();
                break;
            case 'open-ai-synergy-modal':
                this.openAiSynergyReport();
                break;
            case 'close-ai-synergy-modal':
                Nutrition.closeAiSynergyModal();
                break;
            case 'reanalyze-ai-synergy':
                this.reanalyzeAiSynergy();
                break;
            case 'close-ai-synergy-sleep-modal':
                this.closeAiSynergySleepModal();
                break;
            case 'confirm-ai-synergy-sleep':
                await this.confirmAiSynergySleep();
                break;
            case 'synergy-open-checklist':
                Nutrition.openAiSynergyChecklist();
                break;
            case 'synergy-close-checklist':
                Nutrition.closeAiSynergyChecklistSheet();
                break;
            case 'synergy-past-report':
                await Nutrition.openPastAiSynergyReport();
                break;
            case 'synergy-add-meal': {
                Nutrition.closeAiSynergyChecklistSheet();
                const dateISO = event.target?.closest?.('[data-date]')?.dataset.date || null;
                Nutrition.openNewMealModal(dateISO);
                break;
            }
            case 'synergy-add-workout': {
                Nutrition.closeAiSynergyChecklistSheet();
                const dateISO = event.target?.closest?.('[data-date]')?.dataset.date || null;
                Nutrition.openSynergyWorkoutSheet(dateISO);
                break;
            }
            case 'synergy-close-workout-sheet':
                Nutrition.closeSynergyWorkoutSheet();
                break;
            case 'synergy-workout-sheet-save':
                await Nutrition.saveSynergyWorkoutSheet();
                break;
            case 'synergy-start-diary':
                Nutrition.closeAiSynergyChecklistSheet();
                Nutrition.openNewMealModal();
                break;
            case 'synergy-show-pause-form': {
                const form = document.querySelector('[data-synergy-pause-form]');
                if (form) {
                    form.classList.remove('hidden');
                    form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }
                break;
            }
            case 'synergy-set-pause-kind': {
                const target = event.target.closest('[data-pause-kind]');
                if (target) {
                    document.querySelectorAll('[data-pause-kind]').forEach((chip) => {
                        chip.setAttribute('aria-pressed', String(chip === target));
                        chip.classList.toggle('is-active', chip === target);
                    });
                }
                break;
            }
            case 'synergy-set-pause':
                await Nutrition.saveSynergyPause();
                break;
            case 'synergy-resume-pause':
                await Nutrition.saveSynergyCheckin('resume');
                break;
            case 'synergy-checkin-unlogged-workouts':
                await Nutrition.saveSynergyCheckin('unlogged_workouts');
                break;
            case 'synergy-checkin-unlogged-meals':
                await Nutrition.saveSynergyCheckin('unlogged_meals');
                break;
            case 'synergy-open-weight': {
                Nutrition.closeAiSynergyChecklistSheet();
                const dateISO = event.target?.closest?.('[data-date]')?.dataset.date
                    || Nutrition.todayISO();
                Nutrition.openSynergyWeightSheet(dateISO);
                break;
            }
            case 'synergy-close-weight-sheet':
                Nutrition.closeSynergyWeightSheet();
                break;
            case 'synergy-weight-sheet-save':
                await Nutrition.saveSynergyWeightSheet();
                break;
            case 'synergy-weight-step':
                Nutrition.stepWeight(event.target.closest('[data-delta]')?.dataset.delta || 0.1);
                break;
            case 'synergy-weight-direction':
                Nutrition.setWeightDirection(event.target.closest('[data-direction]')?.dataset.direction);
                break;
            case 'synergy-weight-save':
                await Nutrition.saveSynergyWeight();
                break;
            case 'synergy-weight-later':
                Nutrition.snoozeWeightTile('later');
                break;
            case 'synergy-weight-dismiss':
                Nutrition.snoozeWeightTile('lazy');
                break;
        }
    },

    _aiSynergySleepModalState: null,

    /**
     * Opens the sleep-input drum-sheet for the AI Synergy widget. The period is
     * already chosen in the widget itself; this sheet only collects the optional
     * average-sleep figure and then hands control back to confirmAiSynergySleep,
     * which performs the analysis and renders the result inside the widget.
     */
    async launchAiSynergy() {
        if (!this.elements.screens.main || !this.state.user) {
            this.showToast('Сначала войдите в аккаунт', 'info');
            return;
        }

        let readiness = Nutrition._state.aiSynergy.readiness;
        if (!readiness) {
            readiness = await Nutrition.loadAiSynergyReadiness();
        }
        if (readiness?.status !== 'ready') {
            Nutrition.openAiSynergyChecklist();
            return;
        }
        if (readiness?.report_available === false) {
            this.showToast('Новый отчёт откроется в следующий понедельник', 'info');
            return;
        }

        const host = document.getElementById('modals') || document.body;
        const html = Components.aiSynergySleepModal({
            period: Nutrition._state.aiSynergy.period,
            customStart: Nutrition._state.aiSynergy.customRange.start,
            customEnd: Nutrition._state.aiSynergy.customRange.end,
            todayISO: Nutrition.todayISO(),
        });
        const wrapper = document.createElement('div');
        wrapper.innerHTML = html;
        const modalEl = wrapper.firstElementChild;
        host.appendChild(modalEl);

        // Bind the period chips + custom date inputs inside the sheet.
        const filters = modalEl.querySelector('[data-ai-synergy-filters]');
        if (filters) Nutrition.bindAiSynergyFilters(filters);

        this._aiSynergySleepModalState = { modalEl };

        // Clicks on the backdrop, close button and confirm button are routed
        // through the document-level data-action listener (handleAction), so
        // there is no need to re-bind them here - doing so would double-fire.
        const escHandler = (e) => { if (e.key === 'Escape') this.closeAiSynergySleepModal(); };
        document.addEventListener('keydown', escHandler);
        modalEl._onEsc = escHandler;

        // Lock body scroll while the sheet is open
        this._aiSynergySleepModalState.bodyWasLocked = document.body.classList.contains('overflow-hidden');
        document.body.classList.add('overflow-hidden');
    },

    async openAiSynergyReport() {
        const state = Nutrition._state.aiSynergy;
        if (state.result) {
            Nutrition.openAiSynergyModal(state.result);
            return;
        }
        if (state.readiness?.report_state === 'fresh') {
            const saved = await Nutrition.fetchSavedAiSynergyReport();
            if (saved) {
                state.result = saved;
                Nutrition.openAiSynergyModal(saved);
                return;
            }
        }
        if (state.readiness?.status === 'ready') {
            this.launchAiSynergy();
            return;
        }
        Nutrition.openAiSynergyChecklist();
    },

    closeAiSynergySleepModal() {
        if (!this._aiSynergySleepModalState) return;
        const { modalEl, bodyWasLocked } = this._aiSynergySleepModalState;
        this._aiSynergySleepModalState = null;
        if (modalEl._onEsc) {
            document.removeEventListener('keydown', modalEl._onEsc);
            delete modalEl._onEsc;
        }
        if (!bodyWasLocked) document.body.classList.remove('overflow-hidden');

        const panel = modalEl.querySelector('.drum-sheet-panel');
        if (panel) panel.classList.add('is-closing');
        const backdrop = modalEl.querySelector('.drum-sheet-backdrop');
        if (backdrop) backdrop.classList.add('is-closing');

        setTimeout(() => { modalEl.remove(); }, 220);
    },

    openAuthModal(mode = 'login', ctx = {}) {
        // Guard against double-tap/duplicate opens stacking two modals with the
        // same element ids and duplicate keydown listeners.
        const existing = this.elements.modals?.querySelector('.auth-modal') || document.querySelector('.auth-modal');
        if (existing) return;
        const host = this.elements.modals || document.body;
        const html = Components.authModal(mode, ctx);
        const wrapper = document.createElement('div');
        wrapper.innerHTML = html;
        const modalEl = wrapper.firstElementChild;
        modalEl._authCtx = ctx;
        host.appendChild(modalEl);

        // Initialize modal event handlers (CSS handles animations)
        Components.initAuthModal(modalEl, this);
    },

    closeAuthModal() {
        const modalEl = this.elements.modals?.querySelector('.auth-modal');
        if (modalEl) {
            return Components.closeAuthModal(modalEl);
        }
        return Promise.resolve();
    },

    async confirmAiSynergySleep() {
        if (!this._aiSynergySleepModalState?.modalEl) return;
        const modalEl = this._aiSynergySleepModalState.modalEl;

        // Validate the chosen time range before the long request. The period and
        // dates are picked inside this sheet, so the check has to run here.
        const requestData = Nutrition.getAiSynergyRequestData();
        if (Nutrition._state.aiSynergy.period === 'custom') {
            if (!requestData || !requestData.start_date || !requestData.end_date) {
                this.showToast('Укажите кастомный диапазон дат', 'info');
                return;
            }
            const start = new Date(requestData.start_date + 'T00:00:00Z');
            const end = new Date(requestData.end_date + 'T00:00:00Z');
            const diffDays = Math.ceil((end - start) / (1000 * 60 * 60 * 24));
            if (diffDays > 90) {
                this.showToast('Пользовательский диапазон не может превышать 90 дней', 'error');
                return;
            }
        }

        const sleepInput = modalEl.querySelector('#ai-synergy-sleep-input');
        const sleepVal = sleepInput ? parseFloat(sleepInput.value) : NaN;
        const avg_sleep_hours = (!isNaN(sleepVal) && sleepVal >= 4 && sleepVal <= 12)
            ? sleepVal
            : null;

        // Close the sheet before the long request so the user sees the widget
        // flip into its running state underneath.
        this.closeAiSynergySleepModal();

        // Build the request: period selection from the sheet + optional sleep.
        const body = { ...requestData };
        if (avg_sleep_hours != null) body.avg_sleep_hours = avg_sleep_hours;

        const { offsetMinutes } = clientTimezone();
        const endpoint = offsetMinutes != null
            ? `/ai/synergy?tz_offset=${encodeURIComponent(offsetMinutes)}`
            : '/ai/synergy';

        Nutrition.setAiSynergyRunning(true);
        try {
            const resultPayload = await API.postImmediate(
                endpoint,
                body,
                this.state.tokens.access
            );
            Nutrition.setAiSynergyResult(resultPayload);
            this.showToast('Анализ ИИ-Синергии завершён', 'success');
        } catch (e) {
            console.error('[App] AI synergy failed:', e);
            Nutrition.setAiSynergyRunning(false);
            if (e?.status === 409 || e?.data?.detail?.code === 'synergy_not_ready') {
                await Nutrition.loadAiSynergyReadiness();
                Nutrition.openAiSynergyChecklist();
                this.showToast('Данных пока недостаточно для отчёта', 'info');
                return;
            }
            this.showToast(e?.message || 'Не удалось выполнить анализ', 'error');
        }
    },

    async reanalyzeAiSynergy() {
        if (!this.state.tokens?.access) {
            this.showToast('Сначала войдите в аккаунт', 'info');
            return;
        }

        const readiness = Nutrition._state.aiSynergy.readiness;
        if (readiness?.status !== 'ready') {
            Nutrition.openAiSynergyChecklist();
            return;
        }
        if (readiness?.report_available === false) {
            this.showToast('Следующий отчёт откроется в следующий понедельник', 'info');
            return;
        }

        const body = { ...Nutrition.getAiSynergyRequestData() };
        body.force = true;

        const { offsetMinutes } = clientTimezone();
        const endpoint = offsetMinutes != null
            ? `/ai/synergy?tz_offset=${encodeURIComponent(offsetMinutes)}`
            : '/ai/synergy';

        const modal = document.querySelector('.ai-synergy-modal');
        if (modal) {
            const originalBody = modal.querySelector('.ai-synergy-modal__body').innerHTML;
            modal.querySelector('.ai-synergy-modal__body').innerHTML = `
                <div class="ai-synergy-modal__loading flex items-center justify-center py-8">
                    <svg class="animate-spin w-6 h-6 text-purple-500" fill="none" viewBox="0 0 24 24">
                        <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
                        <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg>
                    <span class="ml-3 text-sm text-surface-500 dark:text-zinc-400">Пересчитываем…</span>
                </div>
            `;
        }

        Nutrition.setAiSynergyRunning(true);
        try {
            const resultPayload = await API.postImmediate(
                endpoint,
                body,
                this.state.tokens.access
            );
            Nutrition.setAiSynergyResult(resultPayload);
            // Close the modal and re-open it with the fresh result
            Nutrition.closeAiSynergyModal();
            setTimeout(() => {
                Nutrition.openAiSynergyModal();
            }, 50);
            this.showToast('Анализ ИИ-Синергии обновлён', 'success');
        } catch (e) {
            console.error('[App] AI synergy reanalyze failed:', e);
            Nutrition.setAiSynergyRunning(false);
            if (e?.status === 409 || e?.data?.detail?.code === 'synergy_not_ready') {
                await Nutrition.loadAiSynergyReadiness();
                Nutrition.closeAiSynergyModal();
                Nutrition.openAiSynergyChecklist();
                this.showToast('Данных пока недостаточно для отчёта', 'info');
                return;
            }
            this.showToast(e?.message || 'Не удалось пересчитать', 'error');
            if (modal) {
                modal.querySelector('.ai-synergy-modal__body').innerHTML = originalBody;
            }
        }
    },


    async handleToggleSet(event) {
        const btn = event.target.closest('[data-action="toggle-set"]');
        const row = btn?.closest('[data-set-id]');
        if (!btn || !row) return;
        
        const set_id = row.dataset.setId;
        if (!set_id) return;
        
        const weightInput = row.querySelector('[data-field="weight"]');
        const repsInput = row.querySelector('[data-field="reps"]');
        const weight_kg = weightInput ? parseFloat(weightInput.value) : null;
        const reps = repsInput ? parseInt(repsInput.value) : null;

        const wasCompleted = btn.dataset.completed === 'true';
        const payload = { 
            is_completed: !wasCompleted,
            weight_kg: isNaN(weight_kg) ? null : weight_kg,
            reps: isNaN(reps) ? null : reps
        };
        
        // Update UI immediately (optimistic)
        btn.disabled = true;
        btn.textContent = '...';

        const applyState = (completed) => {
            btn.dataset.completed = String(completed);
            btn.className = TOGGLE_BASE + ' ' + (completed ? TOGGLE_COMPLETED : TOGGLE_UNCOMPLETED);
        };

        try {
            this._pendingToggleSetIds?.add(parseInt(set_id));
            await API.patch(`/workouts/sets/${set_id}`, payload, this.state.tokens.access);

            // Update UI state. Weight/reps stay editable when completed and the
            // carousel is never moved automatically.
            applyState(!wasCompleted);
            btn.textContent = '✓';
            btn.disabled = false;
        } catch (e) {
            if (e?.offlineQueued) {
                // Keep the optimistic state: the request is replayed from the sync queue.
                // Silent — the global network banner reflects offline/syncing status.
                applyState(!wasCompleted);
            } else {
                this.showToast(e.message || 'Ошибка обновления сета', 'error');
            }
            btn.disabled = false;
            btn.textContent = '✓';
        } finally {
            this._pendingToggleSetIds?.delete(parseInt(set_id));
        }
    },

    async handleCompleteWorkout(event) {
        // Re-entry guard: a second click while a completion is in flight is ignored.
        if (this.state.completingWorkout) return;
        this.state.completingWorkout = true;

        // Reflect progress on the trigger button and block repeat clicks.
        const button = event.target.closest('[data-action="complete-workout"]');
        const buttonLabel = button?.querySelector('span') || null;
        const originalLabel = buttonLabel?.textContent ?? null;
        if (button) {
            button.disabled = true;
            button.classList.add('opacity-70', 'cursor-wait');
            button.setAttribute('aria-busy', 'true');
        }
        if (buttonLabel) buttonLabel.textContent = 'Завершаем...';

        try {
            const sessionId = event.target.closest('[data-session-id]')?.dataset.sessionId;
            if (!sessionId) return;

            // Validate workout has exercises with completed sets before confirmation
            const session = Workouts.currentSession;
            let totalSets = 0;
            let completedSets = 0;
            if (session) {
                for (const ex of session.exercises || []) {
                    for (const s of ex.sets || []) {
                        totalSets += 1;
                        if (s.is_completed) completedSets += 1;
                    }
                }
                const hasValidExercises = session.exercises?.some(ex =>
                    ex.sets?.some(s => s.is_completed && (s.weight_kg > 0 || s.reps > 0 || s.duration_seconds > 0 || s.distance_m > 0))
                );

                if (!hasValidExercises) {
                    if (!await Components.confirmModal({
                        title: 'Пустая тренировка',
                        message: 'В тренировке нет выполненных подходов. Завершить всё равно?',
                        confirmText: 'Да, завершить',
                        confirmClass: 'bg-primary-600 hover:bg-primary-700 text-white dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 font-semibold shadow-md',
                        cancelText: 'Добавить подходы',
                    })) {
                        return;
                    }
                }
            }

            const remainingSets = Math.max(0, totalSets - completedSets);
            const allSetsDone = totalSets > 0 && remainingSets === 0;
            const finishMessage = allSetsDone
                ? 'Все подходы выполнены — результат будет сохранён в истории тренировок.'
                : remainingSets > 0
                    ? `Невыполненные подходы (${remainingSets}) не будут сохранены. Выполнено ${completedSets} из ${totalSets}.`
                    : 'Все невыполненные подходы не будут сохранены.';

            if (!await Components.confirmModal({
                title: 'Завершить тренировку?',
                message: finishMessage,
                confirmText: 'Завершить',
                confirmClass: 'bg-primary-600 hover:bg-primary-700 text-white dark:bg-white dark:text-zinc-950 dark:hover:bg-zinc-200 font-semibold shadow-md',
                cancelText: 'Назад'
             })) {
                return;
            }

            // Save session reference BEFORE clearing state
            const sessionToComplete = Workouts.currentSession;

            // Мгновенный сброс активной сессии — плашка «Активная тренировка»
            // должна исчезнуть сразу после клика, не дожидаясь ответа сервера.
            Workouts.markSessionClosedLocally(sessionId);

            // Sync DOM to session BEFORE template prompt so local sessions
            // have latest exercises when completeLocalSession reads from localStorage
            const workoutContainer = document.getElementById('carousel') || document.querySelector('.workout-carousel');
            Workouts.syncSessionFromDOM(workoutContainer);

            // Prompt for template update BEFORE clearing session state
            await Workouts.promptTemplateUpdateIfNeeded(this, sessionToComplete);

            // Persist any in-flight rest timer so its elapsed seconds are recorded
            // on the previous set before the session is closed.
            await Workouts.stopAndSaveRestTimer(sessionToComplete);
            Workouts.clearSessionChangesState(sessionToComplete);
            Workouts.ensureRestTimerStore().clearSession(
                sessionToComplete.isLocal ? sessionToComplete.key : String(sessionToComplete.id)
            );

            // A session created offline has no server id yet: close it locally and queue the request
            if (Workouts.completeLocalSession(this)) {
                await Workouts.clearActiveSessionState(this);
                await this.returnToWorkoutsHome();
                return;
            }

            // Sync the DOM into the in-memory session synchronously before anything
            // else, so a network failure still preserves the real tonnage in
            // localStorage and flushPendingSetEdits sends exactly what was synced.
            const workoutContainer2 = document.getElementById('carousel') || document.querySelector('.workout-carousel');
            Workouts.syncSessionFromDOM(workoutContainer2);

            // Wait for any pending drum picker saves to complete
            await new Promise(r => setTimeout(r, 500));

            // Flush all active weight and rep inputs into session state before completing
            await this.flushPendingSetEdits();

            // Ensure we have a valid token before the completion call
            await this.ensureFreshToken();

            const durationSeconds = Workouts.sessionStartTimestamp
                ? Math.max(0, Math.floor((Date.now() - Workouts.sessionStartTimestamp) / 1000))
                : null;

            try {
                console.log('[handleCompleteWorkout] POST /workouts/sessions/%s/complete', sessionId);
                const resp = await API.post(
                    `/workouts/sessions/${sessionId}/complete`,
                    durationSeconds !== null ? { duration_seconds: durationSeconds } : null,
                    this.state.tokens.access,
                );
                console.log('[handleCompleteWorkout] Complete endpoint response:', resp);
                Workouts.forgetAiPlan(sessionId);
                await Workouts.clearActiveSessionState(this);
                this.showToast('Тренировка завершена!', 'success');
            } catch (e) {
                if (e?.offlineQueued) {
                    // Session is closed locally, the request goes out as soon as the network is back
                    await Workouts.clearActiveSessionState(this);
                    // Use saved session reference since currentSession is now null
                    await Workouts.persistCompletedSessionLocally(sessionId, sessionToComplete);
                    this.showToast('Тренировка завершена! Сеть недоступна, данные будут синхронизированы при появлении связи', 'info');
                    await this.returnToWorkoutsHome();
                    return;
                }
                // Network failure: preserve local state, queue completion for retry, clear active session.
                // No with_ai_analysis here: completion must never auto-trigger the coach.
                if (e?.isNetworkError) {
                    await Workouts.clearActiveSessionState(this);
                    // Use saved session reference since currentSession is now null
                    await Workouts.persistCompletedSessionLocally(sessionId, sessionToComplete);
                    // Enqueue the completion request so it is retried when the connection returns
                    const token = this.state.tokens.access;
                    API.enqueueRequest(
                        'POST',
                        `/workouts/sessions/${sessionId}/complete`,
                        durationSeconds !== null ? { duration_seconds: durationSeconds } : null,
                        token,
                        { offlineSessionKey: null }
                    );
                    this.showToast('Тренировка завершена локально! Сеть недоступна, данные будут синхронизированы при появлении связи', 'info');
                    await this.returnToWorkoutsHome();
                    return;
                }
                // 401/404 or other HTTP error: persist locally so data survives a
                // token refresh or a missing session, then show a clear toast and
                // re-render the dashboard so the stale card does not linger.
                console.error('[handleCompleteWorkout] Failed:', { status: e?.status, message: e?.message });
                const workoutContainer = document.getElementById('carousel') || document.querySelector('.workout-carousel');
                Workouts.syncSessionFromDOM(workoutContainer);
                await Workouts.persistCompletedSessionLocally(sessionId, sessionToComplete);
                await Workouts.clearActiveSessionState(this);
                const msg = e?.status === 401
                    ? 'Сессия истекла. Проверьте подключение и войдите снова.'
                    : e?.status === 404
                    ? 'Тренировка не найдена на сервере.'
                    : (e?.message || 'Ошибка завершения тренировки');
                this.showToast(msg, 'error');
                await this.returnToWorkoutsHome();
                return;
            }

            await this.returnToWorkoutsHome();
        } finally {
            // Always release the guard and the button, whatever path was taken.
            this.state.completingWorkout = false;
            this.state.workoutScreenDismissed = false;
            if (button) {
                button.disabled = false;
                button.classList.remove('opacity-70', 'cursor-wait');
                button.removeAttribute('aria-busy');
            }
            if (buttonLabel && originalLabel !== null) {
                buttonLabel.textContent = originalLabel;
            }
        }
    },

    /**
     * Push every weight, rep value and completion status the user has entered but
     * not yet sent, so the numbers and the completed flag a verdict is written
     * about are the ones on screen. Shared by both completion paths: the coach
     * reads the completed sets, so a value still sitting in an input or a toggle
     * whose PATCH is still in flight would be analysed as the previous one.
     *
     * Always reads current DOM values and PATCHes every set that has meaningful
     * data, so values still sitting in drum-picker inputs (not yet flushed via
     * change/blur) are persisted before the coach reads the completed sets.
     */
    async flushPendingSetEdits() {
        const session = Workouts.currentSession;
        if (!session) return;
        const failed = [];
        // Refresh the token once before the batch so token expiry mid-flush
        // doesn't cause every PATCH to fail silently.
        await this.ensureFreshToken();
        const promises = [];
        for (const ex of (session.exercises || [])) {
            for (const set of (ex.sets || [])) {
                const setId = set.id;
                if (setId == null) continue;

                // Skip temporary/local set IDs (negative numbers, temp-* strings)
                // to avoid 404 errors that trigger false offline detection
                if (!Workouts.isRealSetId(setId)) {
                    console.log('[flushPendingSetEdits] Skipping temp set ID:', setId);
                    continue;
                }

                const payload = {};
                if (set.weight_kg != null && !isNaN(set.weight_kg)) payload.weight_kg = set.weight_kg;
                if (set.reps != null && !isNaN(set.reps)) payload.reps = set.reps;
                if (set.is_completed) payload.is_completed = true;

                if (Object.keys(payload).length <= 1 && !payload.is_completed) continue;

                console.log('[flushPendingSetEdits] Flushing set', setId, payload);
                promises.push(
                    API.patch(`/workouts/sets/${setId}`, payload, this.state.tokens.access).catch(err => {
                        console.error(`[flushPendingSetEdits] Failed to flush set ${setId}:`, err?.message || err);
                        failed.push(setId);
                    })
                );
            }
        }
        await Promise.all(promises);
        if (failed.length) {
            console.warn('[flushPendingSetEdits] Sets that failed to persist:', failed);
        }
    },

    async handleCancelWorkout(event) {
        const sessionId = event.target.closest('[data-session-id]')?.dataset.sessionId;
        if (!await Components.confirmModal({
            title: 'Сбросить тренировку?',
            message: 'Прогресс этой сессии будет полностью утерян.',
            confirmText: 'Сбросить тренировку',
            confirmClass: 'bg-red-600 hover:bg-red-700 text-white shadow-md',
            cancelText: 'Назад'
        })) return;

        // Cancel discards the in-flight rest timer (no save) and clears all
        // timer state so a continued workout starts fresh.
        const cancellingSession = Workouts.currentSession;
        Workouts.dismissRestTimer();
        if (cancellingSession) {
            Workouts.clearSessionChangesState(cancellingSession);
            try {
                localStorage.removeItem(`workout_rest_timer_v1:${cancellingSession.isLocal ? cancellingSession.key : cancellingSession.id}`);
            } catch (e) {}
        }

        if (Workouts.cancelLocalSession(this)) {
            Workouts.clearActiveSessionState(this);
            this.state.workoutScreenDismissed = false;
            await this.returnToWorkoutsHome();
            return;
        }
        // Defensive: local session key is not an integer — never send it to
        // the backend. Handle cancellation locally instead.
        const LOCAL_SESSION_PLACEHOLDER = '__local_session__';
        if (sessionId === LOCAL_SESSION_PLACEHOLDER || !/^\d+$/.test(String(sessionId))) {
            Workouts.markSessionCancelledLocally(sessionId);
            Workouts.clearActiveSessionState(this);
            this.showToast('Тренировка отменена', 'info');
            await this.returnToWorkoutsHome();
            this.state.workoutScreenDismissed = false;
            return;
        }
        try {
            await API.post(`/workouts/sessions/${sessionId}/cancel`, null, this.state.tokens.access);
            Workouts.forgetAiPlan(sessionId);
            Workouts.clearActiveSessionState(this);
            this.showToast('Тренировка отменена', 'info');
        } catch (e) {
            if (e?.offlineQueued) {
                await Workouts.markSessionCancelledLocally(sessionId);
                Workouts.clearActiveSessionState(this);
                this.showToast('Тренировка отменена', 'info');
                await this.returnToWorkoutsHome();
                this.state.workoutScreenDismissed = false;
                return;
            }
            this.showToast(e.message || 'Ошибка отмены тренировки', 'error');
            return;
        }
        this.state.workoutScreenDismissed = false;
        await this.returnToWorkoutsHome();
    },};
