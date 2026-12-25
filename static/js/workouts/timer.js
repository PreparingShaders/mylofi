/**
 * Rest timer UI layer. All timing state lives in `active/restTimerStore.js`
 * (persisted per session); this module renders the pinned bar, the exercise
 * rest settings sheet and writes measured rest back to the set/backend.
 */
import { API } from '../api.js';
import {
    REST_AUTO_START_KEY,
    REST_TIMER_MODE_KEY,
    REST_TIMER_PRESET_KEY,
    SUPERSET_TRANSITION_KEY,
} from './constants.js';
import {
    createRestTimerStore,
    findSetInSession as findSetInStoreSession,
    sessionKeyOf,
} from './active/restTimerStore.js';
import { buildRestPlan, getExerciseRestSeconds, isCardioExercise } from './active/setSequence.js';

const REST_PRESETS = [30, 45, 60, 90, 120, 150, 180];

export const timerMethods = {
    getStoredRestTimerMode() {
        try {
            const stored = localStorage.getItem(REST_TIMER_MODE_KEY);
            return (stored === 'timer' || stored === 'stopwatch') ? stored : 'timer';
        } catch (e) { return 'timer'; }
    },

    getStoredRestTimerPreset() {
        try {
            const stored = parseInt(localStorage.getItem(REST_TIMER_PRESET_KEY), 10);
            return !isNaN(stored) && stored > 0 ? stored : 90;
        } catch (e) { return 90; }
    },

    getStoredSupersetTransitionSeconds() {
        try {
            const stored = parseInt(localStorage.getItem(SUPERSET_TRANSITION_KEY), 10);
            return stored === 15 ? 15 : 0;
        } catch (e) { return 0; }
    },

    saveRestTimerMode(mode) {
        const nextMode = mode === 'stopwatch' ? 'stopwatch' : 'timer';
        this.restTimerMode = nextMode;
        try { localStorage.setItem(REST_TIMER_MODE_KEY, nextMode); } catch (e) {}
        this.ensureRestTimerStore();
        this.restTimerStore.changeMode(nextMode, this.restTimerPresetSeconds || this.getStoredRestTimerPreset());
        this.updateRestTimerUI();
    },

    saveRestTimerPreset(seconds) {
        const value = Math.max(0, Math.min(600, Math.round(Number(seconds) || 0)));
        this.restTimerPresetSeconds = value || 90;
        try { localStorage.setItem(REST_TIMER_PRESET_KEY, String(this.restTimerPresetSeconds)); } catch (e) {}
    },

    saveSupersetTransitionSeconds(seconds) {
        const value = Number(seconds) === 15 ? 15 : 0;
        this.supersetTransitionSeconds = value;
        try { localStorage.setItem(SUPERSET_TRANSITION_KEY, String(value)); } catch (e) {}
        this.updateRestTimerUI();
    },

    ensureRestTimerStore() {
        if (!this.restTimerStore) {
            this.restTimerStore = createRestTimerStore({
                onSettle: (info) => this.handleRestTimerSettled(info),
                onModeChange: (mode) => {
                    this.restTimerMode = mode;
                    try { localStorage.setItem(REST_TIMER_MODE_KEY, mode); } catch (e) {}
                },
            });
        }
        if (!this._restTimerUnsubscribe) {
            this._restTimerUnsubscribe = this.restTimerStore.subscribe((vm) => {
                this.onRestTimerViewModel(vm);
            });
        }
        return this.restTimerStore;
    },

    loadRestAutoStartPrefs() {
        if (this.restAutoStart) return this.restAutoStart;
        const map = new Map();
        try {
            const raw = localStorage.getItem(REST_AUTO_START_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                Object.entries(parsed || {}).forEach(([id, value]) => {
                    map.set(Number(id), value !== false);
                });
            }
        } catch (error) {
            // Preferences are optional.
        }
        this.restAutoStart = map;
        return map;
    },

    saveRestAutoStartPrefs() {
        if (!this.restAutoStart) return;
        try {
            const payload = {};
            this.restAutoStart.forEach((value, key) => { payload[String(key)] = value; });
            localStorage.setItem(REST_AUTO_START_KEY, JSON.stringify(payload));
        } catch (error) {}
    },

    setRestAutoStart(exerciseId, enabled) {
        this.loadRestAutoStartPrefs();
        this.restAutoStart.set(Number(exerciseId), Boolean(enabled));
        this.saveRestAutoStartPrefs();
    },

    resetRestAutoStartMap() {
        this.restAutoStart = null;
    },

    // Cleared by Workouts.destroy(): persisted timer stays for the active session.
    teardownRestTimerUi() {
        this.restTimerStore?.suspendTicker();
        if (this._restTimerUnsubscribe) {
            this._restTimerUnsubscribe();
            this._restTimerUnsubscribe = null;
        }
    },

    getActiveRestExerciseId() {
        const state = this.restTimerStore?.getState?.();
        return state?.ownerExerciseId ?? null;
    },

    isRestTimerActiveFor(exerciseId) {
        const state = this.restTimerStore?.getState?.();
        if (!state) return false;
        return String(state.ownerExerciseId) === String(exerciseId)
            || String(state.nextExerciseId) === String(exerciseId);
    },

    startRestTimerForSet(session, exercise, set) {
        if (!session || !exercise || !set) return null;
        const store = this.ensureRestTimerStore();
        const plan = buildRestPlan({
            session,
            exercise,
            set,
            restAutoStart: this.loadRestAutoStartPrefs(),
            transitionSeconds: this.getStoredSupersetTransitionSeconds(),
        });
        if (!plan || plan.kind === 'none') {
            return null;
        }
        const sessionKey = sessionKeyOf(session);
        if (!sessionKey) return null;
        this.armTimerAudio();
        return store.start({
            sessionKey,
            kind: plan.kind,
            mode: this.getStoredRestTimerMode(),
            ownerSetId: plan.ownerSetId,
            ownerExerciseId: plan.ownerExerciseId,
            nextExerciseId: plan.nextExerciseId,
            nextSetId: plan.nextSetId,
            durationSec: plan.durationSec,
        });
    },

    // Manual timer start: uses the exercise's own rest duration.
    startRestTimer(set, exercise, session) {
        if (exercise && !set) {
            const rest = getExerciseRestSeconds(exercise);
            if (!rest) return null;
            return this.startRestTimerForSet(session || this.currentSession, exercise, {
                id: null,
                rest_seconds: rest,
                is_completed: true,
            });
        }
        return this.startRestTimerForSet(session || this.currentSession, exercise, set);
    },

    restoreRestTimer(session) {
        const store = this.ensureRestTimerStore();
        const vm = store.restore(session);
        this.onRestTimerViewModel(store.getViewModel());
        return vm;
    },

    resumeRestTimerTicker() {
        const store = this.ensureRestTimerStore();
        store.resumeTicker();
    },

    stopAndSaveRestTimer(session = this.currentSession) {
        const store = this.ensureRestTimerStore();
        if (!store.isActive()) return null;
        const info = store.settle();
        // If currentSession was cleared before this call (completion flow),
        // write the measured rest through the explicitly passed session.
        if (info && session && String(sessionKeyOf(session)) !== String(sessionKeyOf(this.currentSession))) {
            this.applySettledRestToSession(session, info);
        }
        return info;
    },

    dismissRestTimer() {
        this.ensureRestTimerStore();
        this.restTimerStore.cancel();
        this._lastTimerOvertime = false;
        this.onRestTimerViewModel(this.restTimerStore.getViewModel());
    },

    rearmRestTimer() {
        const store = this.ensureRestTimerStore();
        if (store.isActive()) {
            store.resumeTicker();
        } else {
            this.restoreRestTimer(this.currentSession);
        }
    },

    // Kept for older callers; all timing is owned by the store now.
    stopRestTimer() {
        this.restTimerStore?.suspendTicker();
    },

    updateRestTimerUI() {
        const store = this.ensureRestTimerStore();
        this.onRestTimerViewModel(store.getViewModel());
    },

    handleRestTimerSettled(info) {
        const sess = this.currentSession;
        if (sess && String(sessionKeyOf(sess)) === String(info.sessionKey)) {
            this.applySettledRestToSession(sess, info);
        }
    },

    applySettledRestToSession(session, info) {
        if (!session || info?.ownerSetId == null) return;
        const found = this.findExerciseOfSet(session, info.ownerSetId)
            || this.findSetInSession(session, info.ownerSetId);
        const targetSet = found?.set || this.findSetInSession(session, info.ownerSetId);
        if (!targetSet || !targetSet.is_completed) return;
        targetSet.rest_time_seconds = info.elapsedSeconds;
        this.lastSavedRestSetId = info.ownerSetId;
        this.applyRestTimeInline(info.ownerSetId, info.elapsedSeconds);
        if (this.isLocalSession(session)) {
            this.persistLocalSession(session);
            this.recordLocalSetPatch(session.key, info.ownerSetId, { rest_time_seconds: info.elapsedSeconds });
            this.autoSaveSession(session);
        } else if (this.isRealSetId(info.ownerSetId)) {
            const token = this.app?.state?.tokens?.access;
            if (token) {
                API.patch(`/workouts/sets/${info.ownerSetId}`, { rest_time_seconds: info.elapsedSeconds }, token)
                    .catch(() => {});
            }
            this.autoSaveSession(session);
        }
    },

    onRestTimerViewModel(vm) {
        const active = Boolean(vm?.active);
        if (active && vm.overtime && !this._lastTimerOvertime) {
            this.playTimerFinishedSignal();
        }
        this._lastTimerOvertime = Boolean(vm?.overtime);

        const bar = document.getElementById('workout-rest-bar');
        if (bar) this.updateRestBarDom(bar, vm);
        // The bar is fixed above the bottom nav; reserve matching space at the
        // end of the workout container in the same frame so the lower set rows
        // stay reachable by vertical scroll instead of hiding under the bar.
        requestAnimationFrame(() => this.syncRestBarClearance());

        document.querySelectorAll('#workout-container .workout-card[data-exercise-id]').forEach((card) => {
            const exId = card.dataset.exerciseId;
            const state = this.restTimerStore?.getState?.();
            const belongs = Boolean(state) && (
                String(state.ownerExerciseId) === String(exId)
                || String(state.nextExerciseId) === String(exId)
            );
            card.classList.toggle('has-rest-timer', belongs);
            const dot = card.querySelector('[data-rest-owner-dot]');
            if (dot) dot.classList.toggle('is-active', belongs);
        });
        document.querySelectorAll('[data-rest-config-trigger]').forEach((btn) => {
            const exId = btn.dataset.exId;
            btn.classList.toggle('is-timer-running', this.isRestTimerActiveFor(exId));
        });
    },

    // Height of the fixed rest bar (0 when hidden) -> bottom clearance on the
    // workout container. Without this the last sets sit underneath the bar
    // and cannot be scrolled out from under it.
    syncRestBarClearance() {
        const container = document.getElementById('workout-container');
        if (!container) return;
        const bar = document.getElementById('workout-rest-bar');
        const visible = Boolean(bar) && !bar.classList.contains('is-hidden');
        const height = visible ? Math.ceil(bar.getBoundingClientRect().height) : 0;
        container.style.setProperty('--rest-bar-clearance', height > 0 ? `${height + 16}px` : '0px');
    },

    // Gently scroll the page so a set row that would land behind the pinned
    // rest bar stays tappable (used after completing a set / inserting one).
    revealAboveRestBar(element) {
        if (!element) return;
        const bar = document.getElementById('workout-rest-bar');
        const scroller = document.getElementById('page-content');
        if (!bar || !scroller || bar.classList.contains('is-hidden')) return;
        requestAnimationFrame(() => {
            if (!document.body.contains(element)) return;
            this.syncRestBarClearance();
            const barRect = bar.getBoundingClientRect();
            const rect = element.getBoundingClientRect();
            const gap = 12;
            const visibleBottom = barRect.top - gap;
            if (rect.bottom > visibleBottom) {
                const delta = Math.min(rect.bottom - visibleBottom, Math.max(0, rect.top - 12));
                if (delta > 0) scroller.scrollBy({ top: delta, behavior: 'smooth' });
            } else if (rect.top < 8) {
                scroller.scrollBy({ top: rect.top - 8, behavior: 'auto' });
            }
        });
    },

    updateRestBarDom(bar, vm) {
        if (!vm?.active) {
            bar.classList.add('is-hidden');
            bar.classList.remove('is-overtime', 'is-transition', 'is-stopwatch');
            return;
        }
        bar.classList.remove('is-hidden');
        bar.classList.toggle('is-overtime', Boolean(vm.overtime));
        bar.classList.toggle('is-transition', vm.kind === 'transition');
        bar.classList.toggle('is-stopwatch', vm.mode === 'stopwatch');
        const kindLabel = vm.kind === 'transition' ? 'Переход' : (vm.mode === 'stopwatch' ? 'Секундомер' : 'Отдых');
        bar.dataset.kind = vm.kind || 'rest';
        const kindEl = bar.querySelector('[data-rest-kind]');
        if (kindEl) kindEl.textContent = kindLabel;
        const timeEl = bar.querySelector('[data-rest-time]');
        if (timeEl) timeEl.textContent = `${vm.overtime ? '+' : ''}${this.formatTimer(vm.valueSeconds || 0)}`;
        const progressEl = bar.querySelector('[data-rest-progress]');
        if (progressEl) progressEl.style.width = `${vm.progress || 0}%`;
        const captionEl = bar.querySelector('[data-rest-caption]');
        if (captionEl) captionEl.textContent = this.buildRestCaption(vm);
        bar.querySelectorAll('[data-action="rest-adjust"]').forEach((btn) => {
            btn.classList.toggle('hidden', vm.mode === 'stopwatch');
        });
        const stopBtn = bar.querySelector('[data-action="rest-skip"]');
        if (stopBtn) stopBtn.textContent = 'Готово';
    },

    buildRestCaption(vm) {
        const state = vm?.state;
        const sess = this.currentSession;
        if (!state || !sess) return '';
        const nextFound = state.nextSetId != null
            ? this.findExerciseOfSet(sess, state.nextSetId)
            : { exercise: null, set: null };
        const exercise = nextFound.exercise
            || (sess.exercises || []).find((ex) => String(ex.id) === String(state.nextExerciseId));
        if (!exercise) return '';
        const setNumber = nextFound.set?.set_number
            ?? ((exercise.sets || []).filter((s) => !s.is_completed)[0]?.set_number ?? 1);
        return `Перед: ${exercise.name} · подход ${setNumber}`;
    },

    armTimerAudio() {
        // AudioContext must be created/resumed after a user gesture; the click
        // that completes a set arms it.
        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;
            if (!this._timerAudioCtx) this._timerAudioCtx = new AudioCtx();
            if (this._timerAudioCtx.state === 'suspended') this._timerAudioCtx.resume().catch(() => {});
        } catch (error) {}
    },

    playTimerFinishedSignal() {
        try {
            if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
                navigator.vibrate([140, 80, 140]);
            }
        } catch (error) {}
        try {
            const ctx = this._timerAudioCtx;
            if (!ctx) return;
            const start = ctx.currentTime;
            [0, 0.22].forEach((offset) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'sine';
                osc.frequency.value = 880;
                gain.gain.setValueAtTime(0.0001, start + offset);
                gain.gain.exponentialRampToValueAtTime(0.2, start + offset + 0.02);
                gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.16);
                osc.connect(gain).connect(ctx.destination);
                osc.start(start + offset);
                osc.stop(start + offset + 0.18);
            });
        } catch (error) {}
    },

    renderPinnedRestBarHtml() {
        return `
            <div id="workout-rest-bar" class="workout-rest-bar is-hidden" role="status" aria-live="polite">
                <div class="workout-rest-bar__top">
                    <span class="workout-rest-bar__kind" data-rest-kind>Отдых</span>
                    <span class="workout-rest-bar__caption" data-rest-caption></span>
                </div>
                <div class="workout-rest-bar__time-row">
                    <span class="workout-rest-bar__time font-mono tabular-nums" data-rest-time>00:00</span>
                </div>
                <div class="workout-rest-bar__progress"><span data-rest-progress></span></div>
                <div class="workout-rest-bar__actions">
                    <button type="button" data-action="rest-adjust" data-step="-15" class="workout-rest-bar__btn workout-rest-bar__btn--step" aria-label="Уменьшить отдых на 15 секунд">−15</button>
                    <button type="button" data-action="rest-adjust" data-step="15" class="workout-rest-bar__btn workout-rest-bar__btn--step" aria-label="Увеличить отдых на 15 секунд">+15</button>
                    <button type="button" data-action="rest-skip" class="workout-rest-bar__btn workout-rest-bar__btn--primary">Готово</button>
                </div>
            </div>
        `;
    },

    renderRestConfigHtml(exercise) {
        if (!exercise || isCardioExercise(exercise)) return '';
        const rest = getExerciseRestSeconds(exercise);
        const running = this.isRestTimerActiveFor(exercise.id);
        const label = rest > 0 ? this.formatTimer(rest) : 'Выкл';
        return `
            <button type="button" class="exercise-rest-config${running ? ' is-timer-running' : ''}"
                    data-action="open-rest-settings" data-rest-config-trigger data-ex-id="${exercise.id}"
                    aria-label="Настроить отдых: ${label}">
                <span class="exercise-rest-config__dot" data-rest-owner-dot aria-hidden="true"></span>
                <span class="exercise-rest-config__icon" aria-hidden="true">⏱</span>
                <span class="exercise-rest-config__label">Отдых</span>
                <span class="exercise-rest-config__value tabular-nums">${label}</span>
                <span class="exercise-rest-config__chevron" aria-hidden="true">▾</span>
            </button>
        `;
    },

    openRestSettingsSheet(app, session, exercise) {
        if (!exercise || isCardioExercise(exercise)) return;
        document.getElementById('restSettingsSheet')?.remove();
        const rest = getExerciseRestSeconds(exercise);
        const mode = this.getStoredRestTimerMode();
        const autoOn = this.loadRestAutoStartPrefs().get(Number(exercise.id)) !== false;
        const transition = this.getStoredSupersetTransitionSeconds();
        const hasCombo = Boolean(exercise.superset_group);
        const sheet = document.createElement('div');
        sheet.id = 'restSettingsSheet';
        sheet.className = 'rest-settings-sheet fixed inset-0 z-[85] pointer-events-auto';
        sheet.innerHTML = `
            <div class="rest-settings-sheet__backdrop absolute inset-0 bg-black/40 dark:bg-black/65" data-rest-sheet-close></div>
            <div class="rest-settings-sheet__panel absolute bottom-0 left-0 right-0" role="dialog" aria-modal="true" aria-label="Настройка отдыха">
                <div class="rest-settings-sheet__handle" aria-hidden="true"></div>
                <div class="rest-settings-sheet__head">
                    <div class="min-w-0">
                        <div class="rest-settings-sheet__eyebrow">Отдых упражнения</div>
                        <div class="rest-settings-sheet__title truncate">${this.escapeHtml(exercise.name)}</div>
                    </div>
                    <button type="button" class="rest-settings-sheet__close" data-rest-sheet-close aria-label="Закрыть">✕</button>
                </div>
                <div class="rest-settings-sheet__body">
                    <div class="rest-settings-sheet__value-row">
                        <button type="button" class="rest-settings-step" data-action="rest-sheet-step" data-step="-15" aria-label="Минус 15 секунд">−15</button>
                        <span class="rest-settings-sheet__value tabular-nums" data-rest-sheet-value>${rest > 0 ? this.formatTimer(rest) : 'Выкл'}</span>
                        <button type="button" class="rest-settings-step" data-action="rest-sheet-step" data-step="15" aria-label="Плюс 15 секунд">+15</button>
                    </div>
                    <div class="rest-settings-presets" role="group" aria-label="Пресеты отдыха">
                        ${REST_PRESETS.map((sec) => `
                            <button type="button" class="rest-settings-preset${rest === sec ? ' is-active' : ''}"
                                    data-action="rest-sheet-preset" data-seconds="${sec}">${this.formatTimer(sec)}</button>
                        `).join('')}
                        <button type="button" class="rest-settings-preset${rest === 0 ? ' is-active' : ''}"
                                data-action="rest-sheet-preset" data-seconds="0">Выкл</button>
                    </div>
                    <div class="rest-settings-row">
                        <span>Автозапуск</span>
                        <button type="button" class="rest-settings-switch${autoOn ? ' is-on' : ''}"
                                data-action="rest-sheet-auto" aria-pressed="${autoOn}">
                            <span class="rest-settings-switch__thumb"></span>
                        </button>
                    </div>
                    <div class="rest-settings-row">
                        <span>Режим</span>
                        <div class="rest-settings-segment" role="group" aria-label="Режим таймера">
                            <button type="button" class="${mode === 'timer' ? 'is-active' : ''}" data-action="rest-sheet-mode" data-mode="timer">Таймер</button>
                            <button type="button" class="${mode === 'stopwatch' ? 'is-active' : ''}" data-action="rest-sheet-mode" data-mode="stopwatch">Секундомер</button>
                        </div>
                    </div>
                    ${hasCombo ? `
                    <div class="rest-settings-row">
                        <span>Переход между упражнениями</span>
                        <div class="rest-settings-segment" role="group" aria-label="Переход между упражнениями супер-сета">
                            <button type="button" class="${transition === 0 ? 'is-active' : ''}" data-action="rest-sheet-transition" data-seconds="0">0 сек</button>
                            <button type="button" class="${transition === 15 ? 'is-active' : ''}" data-action="rest-sheet-transition" data-seconds="15">15 сек</button>
                        </div>
                    </div>` : ''}
                </div>
            </div>
        `;
        const close = () => {
            document.removeEventListener('keydown', onKey);
            sheet.remove();
            this._restSettingsSheet = null;
        };
        const onKey = (event) => { if (event.key === 'Escape') close(); };
        document.addEventListener('keydown', onKey);
        this._restSettingsSheet = { sheet, close, app, session, exercise };

        const rerender = () => {
            const current = getExerciseRestSeconds(exercise);
            const valueEl = sheet.querySelector('[data-rest-sheet-value]');
            if (valueEl) valueEl.textContent = current > 0 ? this.formatTimer(current) : 'Выкл';
            sheet.querySelectorAll('[data-action="rest-sheet-preset"]').forEach((btn) => {
                btn.classList.toggle('is-active', Number(btn.dataset.seconds) === current);
            });
            const value = sheet.querySelector('[data-rest-sheet-value]');
            const card = this.findExerciseCard(exercise.id);
            const cardValue = card?.querySelector('.exercise-rest-config__value');
            if (cardValue) cardValue.textContent = current > 0 ? this.formatTimer(current) : 'Выкл';
        };

        sheet.addEventListener('click', async (event) => {
            if (event.target.closest('[data-rest-sheet-close]')) {
                close();
                return;
            }
            const preset = event.target.closest('[data-action="rest-sheet-preset"]');
            if (preset) {
                const seconds = Number(preset.dataset.seconds);
                await this.applyExerciseRestSeconds(session, exercise, seconds);
                rerender();
                return;
            }
            const step = event.target.closest('[data-action="rest-sheet-step"]');
            if (step) {
                const next = Math.max(0, Math.min(600, getExerciseRestSeconds(exercise) + Number(step.dataset.step)));
                await this.applyExerciseRestSeconds(session, exercise, next);
                rerender();
                return;
            }
            const autoBtn = event.target.closest('[data-action="rest-sheet-auto"]');
            if (autoBtn) {
                const next = autoBtn.getAttribute('aria-pressed') !== 'true';
                autoBtn.setAttribute('aria-pressed', String(next));
                autoBtn.classList.toggle('is-on', next);
                this.setRestAutoStart(exercise.id, next);
                return;
            }
            const modeBtn = event.target.closest('[data-action="rest-sheet-mode"]');
            if (modeBtn) {
                this.saveRestTimerMode(modeBtn.dataset.mode);
                sheet.querySelectorAll('[data-action="rest-sheet-mode"]').forEach((btn) => {
                    btn.classList.toggle('is-active', btn.dataset.mode === this.getStoredRestTimerMode());
                });
                return;
            }
            const transitionBtn = event.target.closest('[data-action="rest-sheet-transition"]');
            if (transitionBtn) {
                this.saveSupersetTransitionSeconds(Number(transitionBtn.dataset.seconds));
                sheet.querySelectorAll('[data-action="rest-sheet-transition"]').forEach((btn) => {
                    btn.classList.toggle('is-active', Number(btn.dataset.seconds) === this.supersetTransitionSeconds);
                });
            }
        });
        (document.getElementById('modals') || document.body).appendChild(sheet);
    },

    async applyExerciseRestSeconds(session, exercise, seconds, { silent = false } = {}) {
        const value = Math.max(0, Math.min(600, Math.round(Number(seconds) || 0)));
        if (!exercise) return;
        const previous = exercise.rest_seconds;
        exercise.rest_seconds = value;
        for (const set of exercise.sets || []) {
            if (!set.is_completed) set.rest_seconds = value;
        }
        const store = this.ensureRestTimerStore();
        const state = store.getState();
        if (state && (String(state.ownerExerciseId) === String(exercise.id)
            || String(state.nextExerciseId) === String(exercise.id))) {
            if (value <= 0) {
                store.cancel();
            } else if (state.mode !== 'stopwatch') {
                store.setDuration(value);
            }
        }
        this.saveRestTimerPreset(value > 0 ? value : this.getStoredRestTimerPreset());
        if (this.sessionChanges) {
            this.sessionChanges = this.getSessionChanges(this.currentSession || session);
        }
        this.recordSessionChangeEvent?.({ type: 'rest', exerciseId: exercise.id, value });

        if (this.isLocalSession(session)) {
            this.persistLocalSession(session);
            this.autoSaveSession(session);
            this.updateWorkoutMetricsUI(session);
            return;
        }
        const token = this.app?.state?.tokens?.access;
        if (!token || !this.isRealSetId(exercise.id)) return;
        try {
            await API.patch(`/workouts/sessions/${session.id}`, {
                exercises: [{ id: exercise.id, rest_seconds: value }],
            }, token);
        } catch (error) {
            if (!silent && !error?.offlineQueued) {
                this.app?.showToast?.(error.message || 'Не удалось сохранить отдых', 'error');
                exercise.rest_seconds = previous;
            }
        }
    },

    restTimeInlineHtml(seconds) {
        const secs = Math.max(0, Math.floor(Number(seconds) || 0));
        return `<div class="rest-time-inline">`
            + `<span class="rest-time-inline__icon" aria-hidden="true">`
            + `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2"/><path d="M9 2h6"/></svg>`
            + `</span>`
            + `<span class="rest-time-inline__label">Отдых</span>`
            + `<span class="rest-time-inline__value">${this.formatTimer(secs)}</span>`
            + `</div>`;
    },

    // Kept for history and older callers.
    renderRestTimeInline(set) {
        if (!set || set.rest_time_seconds == null) return '';
        return this.restTimeInlineHtml(set.rest_time_seconds);
    },

    applyRestTimeInline(setId, seconds) {
        const row = document.querySelector(`.set-row[data-set-id="${String(setId)}"]`);
        if (!row) return;
        const existing = row.nextElementSibling;
        if (existing && existing.classList.contains('rest-time-inline')) {
            existing.remove();
        }
        if (seconds != null) {
            const wrapper = document.createElement('div');
            wrapper.innerHTML = this.restTimeInlineHtml(seconds);
            row.parentNode.insertBefore(wrapper.firstElementChild, row.nextSibling);
        }
    },
};
