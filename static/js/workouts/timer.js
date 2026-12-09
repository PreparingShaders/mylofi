/**
 * Dual-mode rest timer: the stopwatch/countdown preferences, start/stop and
 * autosave of the elapsed rest, the live panel updates and the inline "Отдых"
 * labels under finished set rows.
 *
 * Methods are mixed into the `Workouts` singleton, so `this` and shared state
 * (currentSession, activeRest*) resolve exactly as before.
 */
import { API } from '../api.js';
import { REST_TIMER_MODE_KEY, REST_TIMER_PRESET_KEY } from './constants.js';

export const timerMethods = {
    getStoredRestTimerMode() {
        try {
            const stored = localStorage.getItem(REST_TIMER_MODE_KEY);
            return (stored === 'timer' || stored === 'stopwatch') ? stored : 'timer';
        } catch (e) { return 'timer'; }
    },

    getStoredRestTimerPreset() {
        try {
            const stored = parseInt(localStorage.getItem(REST_TIMER_PRESET_KEY));
            return !isNaN(stored) && stored > 0 ? stored : 90;
        } catch (e) { return 90; }
    },

    saveRestTimerMode(mode) {
        const oldMode = this.restTimerMode;
        if (oldMode === mode) return;

        // Calculate elapsed time before switching modes
        const wasRunning = this.restTimerStartTime != null;
        let elapsedMs = 0;
        if (wasRunning) {
            elapsedMs = Math.max(0, Date.now() - this.restTimerStartTime);
        }

        this.restTimerMode = mode;
        try { localStorage.setItem(REST_TIMER_MODE_KEY, mode); } catch (e) {}

        if (!wasRunning) {
            // Changing the mode when no rest is being measured only changes the
            // preference; it must not arm a timer out of nowhere.
            this.restTimerOvertime = false;
            if (mode === 'stopwatch') {
                this.restTimerTargetTimestamp = null;
                this.restTimerPlannedDuration = null;
            } else {
                const presetSec = this.restTimerPresetSeconds || this.getStoredRestTimerPreset();
                this.restTimerPlannedDuration = presetSec * 1000;
                this.restTimerTargetTimestamp = null;
            }
            this.applyRestTimerModeUI();
            return;
        }

        // Reset timer state for the new mode, preserving elapsed time
        this.restTimerStartTime = Date.now() - elapsedMs;
        this.restTimerOvertime = false;

        if (mode === 'stopwatch') {
            // Stopwatch: counts up from elapsed time, no target
            this.restTimerTargetTimestamp = null;
            this.restTimerPlannedDuration = null;
        } else {
            // Timer: count down from preset, starting from elapsed time
            const presetSec = this.restTimerPresetSeconds || this.getStoredRestTimerPreset();
            this.restTimerPlannedDuration = presetSec * 1000;
            this.restTimerTargetTimestamp = this.restTimerStartTime + this.restTimerPlannedDuration;
        }

        this.applyRestTimerModeUI();
    },

    saveRestTimerPreset(seconds) {
        this.restTimerPresetSeconds = seconds;
        try { localStorage.setItem(REST_TIMER_PRESET_KEY, String(seconds)); } catch (e) {}
    },

    applyRestTimerModeUI() {
        this.restTimerMode = this.restTimerMode || this.getStoredRestTimerMode();
        this.updateAllTimerControlsUI();
        this.updateRestTimerUI();
    },

    updateTimerDuration(seconds) {
        this.saveRestTimerPreset(seconds);
        this.updateAllTimerControlsUI();
        if (this.restTimerStartTime != null) {
            this.restTimerPlannedDuration = seconds * 1000;
            this.restTimerTargetTimestamp = this.restTimerStartTime + this.restTimerPlannedDuration;
            this.restTimerOvertime = false;
        }
        this.updateRestTimerUI();
    },

    // The set (or, for a manually started timer, the exercise) whose rest is
    // currently being measured. Kept in one place so the panel and the ticking
    // display always agree on which card is active.
    getActiveRestExerciseId(session = this.currentSession) {
        if (this.activeRestExerciseId != null) return this.activeRestExerciseId;
        if (this.activeRestForSetId != null && session) {
            return this.findExerciseOfSet(session, this.activeRestForSetId)?.exercise?.id ?? null;
        }
        return null;
    },

    isRestTimerActiveFor(exerciseId) {
        if (this.restTimerStartTime == null) return false;
        const activeExId = this.getActiveRestExerciseId();
        return activeExId != null && String(activeExId) === String(exerciseId);
    },

    // Cached NodeList of the timer faces. The cache is dropped when a panel is
    // re-rendered; the connectedness check also covers full screen re-renders
    // that replace the DOM without going through updateTimerPanel().
    getRestTimerDisplayEls() {
        const cached = this._restTimerDisplayEls;
        if (cached && cached.length && cached[0].isConnected) return cached;
        this._restTimerDisplayEls = document.querySelectorAll('[data-timer-display]');
        return this._restTimerDisplayEls;
    },

    // One source of truth for the numbers and the state label of a timer face.
    // `isActive` is decided by the caller, which knows its exercise id.
    buildRestTimerViewModel(isActive) {
        const mode = this.restTimerMode || this.getStoredRestTimerMode();
        const presetSeconds = this.restTimerPresetSeconds || this.getStoredRestTimerPreset();

        if (!isActive || this.restTimerStartTime == null) {
            return {
                active: false,
                overtime: false,
                showProgress: false,
                progress: 0,
                value: mode === 'stopwatch' ? '00:00' : this.formatTimer(presetSeconds),
                ms: '00',
                state: 'Отдых не запущен',
            };
        }

        const now = Date.now();

        if (mode === 'stopwatch') {
            const elapsedMs = Math.max(0, now - this.restTimerStartTime);
            return {
                active: true,
                overtime: false,
                showProgress: false,
                progress: 0,
                value: this.formatTimer(Math.floor(elapsedMs / 1000)),
                ms: String(Math.floor(elapsedMs / 10) % 100).padStart(2, '0'),
                state: 'Секундомер',
            };
        }

        if (this.restTimerTargetTimestamp == null) {
            return {
                active: true,
                overtime: false,
                showProgress: false,
                progress: 0,
                value: '00:00',
                ms: '00',
                state: 'Отдых',
            };
        }

        const remaining = Math.max(0, Math.ceil((this.restTimerTargetTimestamp - now) / 1000));
        const elapsed = Math.max(0, Math.floor((now - this.restTimerStartTime) / 1000));

        if (remaining <= 0) {
            this.restTimerOvertime = true;
            return {
                active: true,
                overtime: true,
                showProgress: false,
                progress: 100,
                value: this.formatTimer(elapsed),
                ms: String(Math.floor((now - this.restTimerStartTime) / 10) % 100).padStart(2, '0'),
                state: 'Перерыв просрочен',
            };
        }

        this.restTimerOvertime = false;
        const totalSeconds = this.restTimerPlannedDuration ? this.restTimerPlannedDuration / 1000 : presetSeconds;
        return {
            active: true,
            overtime: false,
            showProgress: true,
            progress: Math.min(100, Math.max(0, (elapsed / totalSeconds) * 100)),
            value: this.formatTimer(remaining),
            ms: String(Math.floor((this.restTimerTargetTimestamp - now) / 10) % 100).padStart(2, '0'),
            state: 'Отдых',
        };
    },

    updateAllTimerControlsUI() {
        const mode = this.restTimerMode || this.getStoredRestTimerMode();
        const currentPreset = this.restTimerPresetSeconds || this.getStoredRestTimerPreset();

        document.querySelectorAll('[data-rest-timer-widget]').forEach(widget => {
            widget.querySelectorAll('[data-action="rest-timer-mode"]').forEach(btn => {
                const isActive = btn.dataset.mode === mode;
                btn.classList.toggle('is-active', isActive);
                btn.setAttribute('aria-pressed', String(isActive));
            });

            const thumb = widget.querySelector('[data-timer-mode-thumb]');
            if (thumb) {
                thumb.style.transform = mode === 'stopwatch' ? 'translateX(100%)' : 'translateX(0)';
            }

            widget.querySelectorAll('[data-action="rest-timer-preset"]').forEach(btn => {
                const isActive = parseInt(btn.dataset.preset) === currentPreset;
                btn.classList.toggle('is-active', isActive);
                btn.setAttribute('aria-pressed', String(isActive));
            });

            const presets = widget.querySelector('[data-timer-presets]');
            if (presets) presets.classList.toggle('hidden', mode === 'stopwatch');

            const customInput = widget.querySelector('[data-action="rest-timer-custom"]');
            if (customInput && document.activeElement !== customInput) {
                customInput.value = String(currentPreset);
            }
        });
    },

    // Keeps the preset chips in sync while the user types a custom duration.
    // Unlike updateAllTimerControlsUI this never rewrites the input value, so
    // typing is not interrupted.
    syncRestTimerPresetChips(input) {
        const widget = input?.closest?.('[data-rest-timer-widget]');
        if (!widget) return;
        const value = parseInt(input.value);
        widget.querySelectorAll('[data-action="rest-timer-preset"]').forEach(btn => {
            const isActive = !isNaN(value) && parseInt(btn.dataset.preset) === value;
            btn.classList.toggle('is-active', isActive);
            btn.setAttribute('aria-pressed', String(isActive));
        });
    },

    // ===== Dual-mode rest timer helpers end =====

    startRestTimer(set, exercise, session) {
        this.stopRestTimer();
        this.restTimerMode = this.restTimerMode || this.getStoredRestTimerMode();
        this.restTimerPresetSeconds = this.restTimerPresetSeconds || this.getStoredRestTimerPreset();
        this.restTimerStartTime = Date.now();
        this.restTimerOvertime = false;
        this.restSavedBySetId = null;
        this.lastSavedRestSetId = null;
        this.activeRestForSetId = set?.id ?? null;
        this.activeRestExerciseId = exercise?.id ?? (set ? this.findExerciseOfSet(session || this.currentSession, set.id)?.exercise?.id : null);

        if (this.restTimerMode === 'stopwatch') {
            // Stopwatch mode: no countdown target, counts up from zero
            this.restTimerTargetTimestamp = null;
            this.restTimerPlannedDuration = null;
        } else {
            // Timer mode: count down from the configured preset
            const durationSec = this.restTimerPresetSeconds || set?.rest_seconds || 90;
            this.restTimerPlannedDuration = durationSec * 1000;
            this.restTimerTargetTimestamp = this.restTimerStartTime + this.restTimerPlannedDuration;
        }

        this.applyRestTimerModeUI();

        if (exercise?.id) {
            this.switchExerciseTab(exercise.id, 'timer');
            const container = this.app?.elements?.pageContent || document;
            this.updateTimerPanel(exercise.id, exercise, container);
        } else {
            this.updateRestTimerUI();
        }

        this.restTimerInterval = setInterval(() => this.updateRestTimerUI(), 250);
    },

    // Low-level: stop the interval without saving.
    stopRestTimer() {
        if (this.restTimerInterval) {
            clearInterval(this.restTimerInterval);
            this.restTimerInterval = null;
        }
    },

    // Stop the active timer and persist the elapsed seconds onto the set it
    // belongs to (the previous completed set that started this rest period).
    // Called when the next set is completed, or when the workout is finished.
    async stopAndSaveRestTimer(session) {
        const sess = session || this.currentSession;
        if (!sess || this.restTimerStartTime == null) {
            this.stopRestTimer();
            return;
        }
        const elapsed = Math.max(0, Math.floor((Date.now() - this.restTimerStartTime) / 1000));
        
        // Find the set: activeRestForSetId, or if null, try to find the last completed set for the active exercise
        let setId = this.activeRestForSetId;
        if (!setId && this.activeRestExerciseId) {
            const exercise = sess.exercises?.find(ex => String(ex.id) === String(this.activeRestExerciseId));
            const lastSet = exercise?.sets?.filter(s => s.is_completed).pop();
            setId = lastSet?.id;
        }

        if (setId) {
            const targetSet = this.findSetInSession(sess, setId);
            if (targetSet) {
                targetSet.rest_time_seconds = elapsed;
                this.applyRestTimeInline(setId, elapsed);
            }
            this.lastSavedRestSetId = setId;
        }

        const ownerEx = setId ? this.findExerciseOfSet(sess, setId)?.exercise : 
                        (this.activeRestExerciseId ? sess.exercises?.find(ex => String(ex.id) === String(this.activeRestExerciseId)) : null);

        this.stopRestTimer();
        this.activeRestForSetId = null;
        this.activeRestExerciseId = null;
        this.restTimerStartTime = null;
        this.restTimerTargetTimestamp = null;
        this.restTimerPlannedDuration = null;
        this.restTimerOvertime = false;
        this.updateRestTimerUI();

        if (ownerEx?.id) {
            this.updateTimerPanel(ownerEx.id, ownerEx, this.app?.elements?.pageContent || document);
        }

        if (setId && !this.isLocalSession(sess) && this.isRealSetId(setId)) {
            const token = this.app?.state?.tokens?.access;
            if (token) {
                API.patch(`/workouts/sets/${setId}`, { rest_time_seconds: elapsed }, token).catch(() => {});
            }
        }
        if (this.isLocalSession(sess)) {
            this.persistLocalSession(sess);
            if (setId) this.recordLocalSetPatch(sess.key, setId, { rest_time_seconds: elapsed });
        }
    },

    // Discard the running timer without persisting (the set that owns the timer
    // was unchecked). The save chain is forgotten. The "Готов" button uses
    // stopAndSaveRestTimer() instead, so this is only for abortive paths.
    dismissRestTimer() {
        const setId = this.activeRestForSetId;
        const sess = this.currentSession;
        const ownerEx = setId != null && sess ? this.findExerciseOfSet(sess, setId) : { exercise: null };

        this.stopRestTimer();
        this.activeRestForSetId = null;
        this.activeRestExerciseId = null;
        this.restTimerStartTime = null;
        this.restTimerTargetTimestamp = null;
        this.restTimerPlannedDuration = null;
        this.restTimerOvertime = false;
        this.lastSavedRestSetId = null;
        this.restSavedBySetId = null;
        // Persist the current mode so it survives across workouts
        this.restTimerMode = this.getStoredRestTimerMode();

        // Refresh the Timer panel on the owning exercise card.
        if (ownerEx.exercise?.id) {
            this.updateTimerPanel(ownerEx.exercise.id, ownerEx.exercise);
        }
    },

    // Re-arm the interval after a backgrounded/frozen tab resumes. The target
    // timestamp is kept across the suspend, so the count-down value is correct
    // immediately; only the ticking interval needs to be re-created.
    rearmRestTimer() {
        // In stopwatch mode there's no target timestamp — rearm from start time
        if (this.restTimerTargetTimestamp == null && this.restTimerStartTime != null) {
            // Stopwatch mode: rearm if we have a start time
            this.restTimerMode = 'stopwatch';
        } else if (this.restTimerTargetTimestamp == null) {
            return;
        } else {
            this.restTimerMode = 'timer';
        }
        if (this.restTimerInterval) return;
        this.applyRestTimerModeUI();
        this.updateRestTimerUI();
        this.restTimerInterval = setInterval(() => this.updateRestTimerUI(), 250);
    },

    updateRestTimerUI() {
        const sess = this.currentSession;
        if (!sess) return;

        const activeExId = this.getActiveRestExerciseId(sess);
        const timerDisplays = this.getRestTimerDisplayEls();

        timerDisplays.forEach(displayEl => {
            const exId = displayEl.getAttribute('data-timer-panel-ex-id');
            const isActive = this.restTimerStartTime != null
                && activeExId != null
                && String(exId) === String(activeExId);

            const vm = this.buildRestTimerViewModel(isActive);

            const valueEl = displayEl.querySelector('[data-timer-value]');
            const msEl = displayEl.querySelector('[data-timer-ms]');
            const stateEl = displayEl.querySelector('[data-timer-state]');
            const progressWrapEl = displayEl.querySelector('[data-timer-progress-wrap]');
            const progressEl = displayEl.querySelector('[data-timer-progress]');
            const startBtn = displayEl.querySelector('[data-action="start-rest-timer"]');
            const saveBtn = displayEl.querySelector('[data-action="dismiss-rest-timer"]');

            if (valueEl) valueEl.textContent = vm.value;
            if (msEl) msEl.textContent = vm.ms;
            if (stateEl) stateEl.textContent = vm.state;

            displayEl.classList.toggle('is-active', vm.active);
            displayEl.classList.toggle('is-overtime', vm.overtime);

            if (progressWrapEl) progressWrapEl.classList.toggle('hidden', !vm.showProgress);
            if (progressEl) progressEl.style.width = vm.showProgress ? `${vm.progress}%` : '0%';
            if (startBtn) startBtn.classList.toggle('hidden', vm.active);
            if (saveBtn) saveBtn.classList.toggle('hidden', !vm.active);
        });
    },

     // Shared inner markup for the muted rest-time line shown between set rows.
     restTimeLabelHtml(seconds) {
         const secs = Math.floor(Number(seconds) || 0);
         return `<span aria-hidden="true">⏱</span>`
             + `<span class="font-mono tabular-nums">${this.formatTimer(secs)}</span>`
             + `<span class="font-semibold">Отдых</span>`;
     },

     // Render the Timer tab panel content for an exercise card: the mode switch,
     // the quick presets and the timer face with start/save actions. The face is
     // always rendered with the same nodes so updateRestTimerUI() only has to
     // write values and toggle classes — no mid-run innerHTML replacement.
     renderTimerPanel(exercise) {
         const mode = this.restTimerMode || this.getStoredRestTimerMode();
         const currentPreset = this.restTimerPresetSeconds || this.getStoredRestTimerPreset();
         const presets = [30, 60, 90, 120, 180];
         const presetLabels = { 30: '30с', 60: '1м', 90: '1.5м', 120: '2м', 180: '3м' };
         const isActive = this.isRestTimerActiveFor(exercise.id);
         const vm = this.buildRestTimerViewModel(isActive);
         const autoOn = !(this.restAutoStart && this.restAutoStart.get(Number(exercise.id)) === false);

         return `
             <div class="rest-timer-widget" data-rest-timer-widget>
                 <div class="rest-timer-topline">
                     <div class="rest-timer-mode rest-timer-mode--icons" role="group" aria-label="Режим таймера отдыха">
                         <button type="button" data-action="rest-timer-mode" data-mode="timer"
                                 class="rest-timer-mode__btn${mode === 'timer' ? ' is-active' : ''}"
                                 aria-label="Таймер обратного отсчёта" title="Таймер"
                                 aria-pressed="${mode === 'timer'}">
                             <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2"/><path d="M9 2h6"/></svg>
                         </button>
                         <button type="button" data-action="rest-timer-mode" data-mode="stopwatch"
                                 class="rest-timer-mode__btn${mode === 'stopwatch' ? ' is-active' : ''}"
                                 aria-label="Секундомер" title="Секундомер"
                                 aria-pressed="${mode === 'stopwatch'}">
                             <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13.5" r="7.5"/><path d="M12 10v4l2.4 1.7"/><path d="M9.5 2.5h5"/><path d="M12 2.5V5"/><path d="M19.2 6.3l1.4 1.4"/></svg>
                         </button>
                     </div>

                     <div class="rest-timer-presets${mode === 'stopwatch' ? ' hidden' : ''}" data-timer-presets>
                         ${presets.map(sec => `
                             <button type="button" data-action="rest-timer-preset" data-preset="${sec}"
                                     class="rest-timer-preset${currentPreset === sec ? ' is-active' : ''}"
                                     aria-pressed="${currentPreset === sec}">
                                 ${presetLabels[sec] || (sec + 'с')}
                             </button>
                         `).join('')}
                         <label class="rest-timer-custom">
                             <input type="number" min="1" max="600" inputmode="numeric"
                                    data-action="rest-timer-custom" aria-label="Своя длительность отдыха, секунды"
                                    value="${currentPreset}" placeholder="Сек"
                                    class="glass-input rest-timer-custom__input">
                             <span>с</span>
                         </label>
                     </div>

                     <button type="button" data-action="toggle-rest-auto" data-ex-id="${exercise.id}"
                             class="rest-auto-toggle rest-auto-toggle--inline"
                             aria-label="Автозапуск отдыха после подхода" title="Автозапуск отдыха"
                             aria-pressed="${autoOn}">
                         <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 2L4.5 13H11l-1 9 8.5-11H12l1-9z"/></svg>
                     </button>
                 </div>

                 <div class="rest-timer-face${vm.active ? ' is-active' : ''}${vm.overtime ? ' is-overtime' : ''}"
                      data-timer-display data-timer-panel-ex-id="${exercise.id}">
                     <div class="rest-timer-face__main">
                         <div class="rest-timer-face__info">
                             <div class="rest-timer-face__status">
                                 <span class="rest-timer-face__dot" aria-hidden="true"></span>
                                 <span data-timer-state>${vm.state}</span>
                             </div>
                             <div class="rest-timer-face__time">
                                 <span class="rest-timer-face__value" data-timer-value>${vm.value}</span>
                                 <span class="rest-timer-face__ms" data-timer-ms>${vm.ms}</span>
                             </div>
                         </div>
                         <div class="rest-timer-face__actions">
                             <button type="button" data-action="start-rest-timer" data-ex-id="${exercise.id}"
                                     class="rest-timer-btn rest-timer-btn--start rest-timer-btn--round${vm.active ? ' hidden' : ''}"
                                     aria-label="Запустить отдых">
                                 <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.14v13.72a1 1 0 0 0 1.54.84l10.02-6.86a1 1 0 0 0 0-1.68L9.54 4.3A1 1 0 0 0 8 5.14z"/></svg>
                             </button>
                             <button type="button" data-action="dismiss-rest-timer"
                                     class="rest-timer-btn rest-timer-btn--save rest-timer-btn--round${vm.active ? '' : ' hidden'}"
                                     aria-label="Завершить отдых">
                                 <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>
                             </button>
                         </div>
                     </div>
                     <div class="rest-timer-face__bar${vm.showProgress ? '' : ' hidden'}" data-timer-progress-wrap>
                         <div class="rest-timer-face__bar-fill" data-timer-progress style="width: ${vm.progress}%"></div>
                     </div>
                 </div>
             </div>
         `;
     },

  storeTabState(exerciseId, targetTab) {
      if (!this.exerciseActiveTabs) {
          this.exerciseActiveTabs = new Map();
      }
      this.exerciseActiveTabs.set(String(exerciseId), targetTab);
      try {
          const obj = Object.fromEntries(this.exerciseActiveTabs);
          localStorage.setItem('exerciseActiveTabs', JSON.stringify(obj));
      } catch (e) {}
  },

  getStoredTabState(exerciseId) {
      if (!this.exerciseActiveTabs) {
          this.exerciseActiveTabs = new Map();
          try {
              const stored = localStorage.getItem('exerciseActiveTabs');
              if (stored) {
                  const parsed = JSON.parse(stored);
                  Object.entries(parsed).forEach(([k, v]) => this.exerciseActiveTabs.set(k, v));
              }
          } catch (e) {}
      }
      return this.exerciseActiveTabs.get(String(exerciseId)) || 'timer';
  },

  // Switch the active tab for a specific exercise card with state persistence.
  switchExerciseTab(exerciseId, targetTab, cardElement) {
      const card = cardElement?.closest?.('[data-exercise-id]')
          || cardElement
          || this.findExerciseCard(exerciseId)
          || document.querySelector('.workout-card');
      if (!card) return;

      card.querySelectorAll('[data-tab]').forEach(btn => {
          const t = btn.getAttribute('data-tab');
          const match = t === targetTab || (targetTab === 'ai-analysis' && t === 'ai_advice') || (targetTab === 'ai_advice' && t === 'ai-analysis');
          btn.setAttribute('data-active', match ? 'true' : 'false');
      });

      card.querySelectorAll('[data-tab-panel]').forEach(panel => {
          const panelType = panel.getAttribute('data-tab-panel');
          const match = panelType === targetTab || (targetTab === 'ai-analysis' && panelType === 'ai_advice') || (targetTab === 'ai_advice' && panelType === 'ai-analysis');
          if (match) {
              panel.classList.remove('hidden');
          } else {
              panel.classList.add('hidden');
          }
      });

      this.storeTabState(exerciseId, targetTab);

      const rootContainer = document.getElementById('workout-container') || card.closest('#workout-container') || document;
      if ((targetTab === 'ai-analysis' || targetTab === 'ai_advice') && rootContainer) {
          requestAnimationFrame(async () => {
              const sessionId = this.currentSession?.id || this.currentSession?.key;
              if (sessionId) {
                  await this.ensureAiPlanLoaded(this.app, sessionId);
              }
              this.updateAiPlanBadges(rootContainer);
          });
      }

      if (targetTab === 'timer') {
          const exercise = this.currentSession?.exercises?.find(ex => String(ex.id) === String(exerciseId));
          if (exercise) {
              this.updateTimerPanel(exerciseId, exercise, rootContainer);
              this.updateRestTimerUI();
          }
      }
  },

     // Refresh the Timer panel content for an exercise (e.g. after the timer state changes).
     updateTimerPanel(exerciseId, exercise, container) {
         const card = this.findExerciseCard(exerciseId, container)
             || this.findExerciseCard(exerciseId);
         if (!card) return;
      const panelContent = card.querySelector('[data-tab-panel="timer"] > .timer-panel-content[data-timer-panel-content]');
      if (!panelContent) {
          console.warn('[Workouts] Timer panel content not found for exercise', exerciseId);
          return;
      }
       panelContent.innerHTML = this.renderTimerPanel(exercise);
       // The timer display nodes were just replaced; drop the cached NodeList.
       this._restTimerDisplayEls = null;
      },

     refreshAllTimerPanels(container) {
         const sess = this.currentSession;
         if (!sess || !sess.exercises) return;
         sess.exercises.forEach(ex => {
             this.updateTimerPanel(ex.id, ex, container);
         });
     },


    // HTML fragment rendered inside the exercise card template after each set
    // row (except the last) when that set already has a measured rest time.
    renderRestTimeInline(set) {
        if (!set || set.rest_time_seconds == null) return '';
        return `<div class="rest-time-inline flex items-center gap-1.5 ml-3 my-1 text-xs text-surface-600 dark:text-surface-300 font-mono tabular-nums font-semibold">`
            + `<span aria-hidden="true" class="text-sm">⏱</span>`
            + `<span class="text-surface-500 uppercase font-semibold text-[10px]">Отдых:</span>`
            + `<span class="font-mono tabular-nums text-lime-600 dark:text-lime-400 font-bold">${this.formatTimer(set.rest_time_seconds)}</span>`
            + `</div>`;
    },

    applyRestTimeInline(setId, seconds) {
        const row = document.querySelector(`[data-set-id="${String(setId)}"]`);
        if (!row) return;
        const existing = row.nextElementSibling;
        if (existing && existing.classList.contains('rest-time-inline')) {
            existing.remove();
        }
        if (seconds != null) {
            const wrapper = document.createElement('div');
            wrapper.className = 'rest-time-inline flex items-center gap-1.5 ml-3 my-1 text-xs text-surface-600 dark:text-surface-300 font-mono tabular-nums font-semibold';
            wrapper.innerHTML = `<span aria-hidden="true" class="text-sm">⏱</span>`
                + `<span class="text-surface-500 uppercase font-semibold text-[10px]">Отдых:</span>`
                + `<span class="font-mono tabular-nums text-lime-600 dark:text-lime-400 font-bold">${this.formatTimer(seconds)}</span>`;
            row.parentNode.insertBefore(wrapper, row.nextSibling);
        }
    },
};
