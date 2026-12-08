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
        let elapsedMs = 0;
        if (this.restTimerStartTime != null) {
            elapsedMs = Math.max(0, Date.now() - this.restTimerStartTime);
        }

        this.restTimerMode = mode;
        try { localStorage.setItem(REST_TIMER_MODE_KEY, mode); } catch (e) {}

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
        this.updateRestTimerUI();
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
            this.updateRestTimerUI();
        }
    },

    updateAllTimerControlsUI() {
        const mode = this.restTimerMode || this.getStoredRestTimerMode();
        const currentPreset = this.restTimerPresetSeconds || this.getStoredRestTimerPreset();
        const presetValues = [30, 60, 90, 120, 180];
        const activePreset = presetValues.includes(currentPreset) ? currentPreset : null;

        document.querySelectorAll('[data-tab-panel="timer"]').forEach(panel => {
            const panelContent = panel.querySelector('.timer-panel-content[data-timer-panel-content]');
            if (!panelContent) return;

            const modeToggle = panelContent.querySelector('.relative.flex.rounded-md.glass');
            if (modeToggle) {
                const indicator = modeToggle.querySelector('span.absolute.inset-y-0\\.5');
                if (indicator) {
                    indicator.style.transform = mode === 'stopwatch' ? 'translateX(100%)' : 'translateX(0)';
                }
            }

            panelContent.querySelectorAll('[data-action="rest-timer-mode"]').forEach(btn => {
                const btnMode = btn.dataset.mode;
                const isActive = btnMode === mode;
                if (isActive) {
                    btn.className = 'relative z-10 flex-1 py-1 px-1.5 rounded-[6px] text-[10px] font-semibold transition-all duration-200 text-white shadow-sm';
                } else {
                    btn.className = 'relative z-10 flex-1 py-1 px-1.5 rounded-[6px] text-[10px] font-semibold transition-all duration-200 text-surface-600 dark:text-surface-300';
                }
                btn.setAttribute('aria-pressed', String(isActive));
            });

            panelContent.querySelectorAll('[data-action="rest-timer-preset"]').forEach(btn => {
                const presetSec = parseInt(btn.dataset.preset);
                const isActive = !isNaN(presetSec) && presetSec === activePreset;
                if (isActive) {
                    btn.className = 'flex-shrink-0 px-2.5 py-1 rounded-md text-[10px] font-semibold transition-colors bg-primary-600 text-white dark:bg-primary-500 dark:text-zinc-950 shadow-[0_0_0_1px_rgba(132,204,22,0.5)] shadow-sm';
                } else {
                    btn.className = 'flex-shrink-0 px-2.5 py-1 rounded-md text-[10px] font-semibold transition-colors bg-white/5 dark:bg-white/10 text-surface-600 dark:text-surface-300 hover:bg-white/10 dark:hover:bg-white/20';
                }
                btn.setAttribute('aria-pressed', String(isActive));
            });

            const customInput = panelContent.querySelector('[data-action="rest-timer-custom"]');
            if (customInput) {
                customInput.value = String(currentPreset);
            }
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
            const durationSec = this.restTimerPresetSeconds || (set.rest_seconds || 90);
            this.restTimerPlannedDuration = durationSec * 1000;
            this.restTimerTargetTimestamp = this.restTimerStartTime + this.restTimerPlannedDuration;
        }

        this.applyRestTimerModeUI();
        this.updateRestTimerUI();
        this.restTimerInterval = setInterval(() => this.updateRestTimerUI(), 250);

        if (exercise?.id) {
            this.switchExerciseTab(exercise.id, 'timer');
            const container = this.app?.elements?.pageContent || document;
            this.updateTimerPanel(exercise.id, exercise, container);
        }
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

        const activeExId = this.activeRestExerciseId || (this.activeRestForSetId != null ? this.findExerciseOfSet(sess, this.activeRestForSetId)?.exercise?.id : null);
        // Cache the display nodes: querying the DOM 4x/second (and on every
        // 250ms tick) is needless CPU/battery drain while a workout is open.
        // The cache is invalidated whenever the timer panel is re-rendered.
        const timerDisplays = (this._restTimerDisplayEls && this._restTimerDisplayEls.length)
            ? this._restTimerDisplayEls
            : (this._restTimerDisplayEls = document.querySelectorAll('[data-timer-display]'));

        timerDisplays.forEach(displayEl => {
            const exId = displayEl.getAttribute('data-timer-panel-ex-id');
            const isActiveForThisEx = this.restTimerStartTime != null && activeExId != null && String(exId) === String(activeExId);

            if (!isActiveForThisEx) {
                if (!displayEl.textContent.includes('Таймер отдыха не запущен')) {
                    displayEl.innerHTML = `<div class="text-center py-2 text-xs text-surface-500">Таймер отдыха не запущен</div>`;
                }
                return;
            }

            const mode = this.restTimerMode || 'timer';
            const now = Date.now();
            let displayValue, displayMs, cssClass, stateText, showProgress, progressPercent;

            if (mode === 'stopwatch') {
                const elapsedMs = Math.max(0, now - this.restTimerStartTime);
                const elapsed = Math.floor(elapsedMs / 1000);
                displayValue = this.formatTimer(elapsed);
                displayMs = Math.floor(elapsedMs / 10) % 100;
                cssClass = 'font-mono text-3xl font-bold tabular-nums text-lime-600 dark:text-lime-400';
                stateText = 'Секундомер';
                showProgress = false;
            } else {
                if (this.restTimerTargetTimestamp == null) {
                    displayValue = '00:00';
                    displayMs = 0;
                    cssClass = 'font-mono text-3xl font-bold tabular-nums text-lime-600 dark:text-lime-400';
                    stateText = 'Отдых';
                    showProgress = false;
                } else {
                    const remaining = Math.max(0, Math.ceil((this.restTimerTargetTimestamp - now) / 1000));
                    const elapsed = Math.max(0, Math.floor((now - this.restTimerStartTime) / 1000));

                    if (remaining <= 0) {
                        this.restTimerOvertime = true;
                        const overtimeDisplay = elapsed;
                        displayValue = this.formatTimer(overtimeDisplay);
                        displayMs = Math.floor((now - this.restTimerStartTime) / 10) % 100;
                        cssClass = 'font-mono text-3xl font-bold tabular-nums text-rose-500 dark:text-rose-400 animate-pulse';
                        stateText = 'Перерыв просрочен';
                        showProgress = false;
                    } else {
                        this.restTimerOvertime = false;
                        displayValue = this.formatTimer(remaining);
                        displayMs = Math.floor((this.restTimerTargetTimestamp - now) / 10) % 100;
                        cssClass = 'font-mono text-3xl font-bold tabular-nums text-lime-600 dark:text-lime-400';
                        stateText = 'Отдых';
                        showProgress = true;
                        const totalSeconds = this.restTimerPlannedDuration ? this.restTimerPlannedDuration / 1000 : 90;
                        progressPercent = Math.min(100, (elapsed / totalSeconds) * 100);
                    }
                }
            }

            let remainingEl = displayEl.querySelector(`[id^="rest-timer-remaining-"]`);
            if (!remainingEl) {
                const exerciseId = exId;
                const isOvertime = this.restTimerOvertime === true;
                displayEl.innerHTML = `
                    <div class="p-3 rounded-2xl glass flex flex-col items-center justify-center space-y-2">
                        <div class="flex items-center gap-2 text-xs text-surface-500 dark:text-surface-400">
                            <span class="w-2 h-2 rounded-full bg-lime-500 animate-pulse"></span>
                            <span id="rest-timer-state-${exerciseId}">${stateText}</span>
                        </div>
                        <div class="flex items-baseline gap-1 font-mono text-3xl font-bold tabular-nums ${isOvertime ? 'text-rose-500 dark:text-rose-400 animate-pulse' : 'text-lime-600 dark:text-lime-400'}">
                            <span id="rest-timer-remaining-${exerciseId}">00:00</span>
                            <span class="text-xs font-normal text-surface-400" id="rest-timer-ms-${exerciseId}">00</span>
                        </div>
                        <div class="w-full bg-surface-200 dark:bg-zinc-800 h-1.5 rounded-full overflow-hidden" id="rest-timer-progress-wrap-${exerciseId}">
                            <div class="h-full bg-lime-500 transition-all duration-100" id="rest-timer-progress-${exerciseId}" style="width: 0%"></div>
                        </div>
                        <button type="button" data-action="dismiss-rest-timer"
                                class="w-full py-2 bg-lime-600 hover:bg-lime-700 text-white dark:bg-lime-500 dark:hover:bg-lime-600 rounded-xl font-semibold text-xs transition-colors">
                            Готов / Сохранить
                        </button>
                    </div>
                `;
                remainingEl = displayEl.querySelector(`[id^="rest-timer-remaining-"]`);
            }

            const msEl = displayEl.querySelector(`[id^="rest-timer-ms-"]`);
            const stateEl = displayEl.querySelector(`[id^="rest-timer-state-"]`);
            const progressEl = displayEl.querySelector(`[id^="rest-timer-progress-"]`);
            const progressWrapEl = displayEl.querySelector(`[id^="rest-timer-progress-wrap-"]`);

            if (remainingEl) {
                remainingEl.textContent = displayValue;
                remainingEl.className = cssClass;
            }
            if (msEl) msEl.textContent = String(displayMs).padStart(2, '0');
            if (stateEl) stateEl.textContent = stateText;
            if (progressWrapEl) progressWrapEl.style.display = showProgress ? 'block' : 'none';
            if (progressEl && showProgress) progressEl.style.width = `${progressPercent}%`;
        });
    },

     // Shared inner markup for the muted rest-time line shown between set rows.
     restTimeLabelHtml(seconds) {
         const secs = Math.floor(Number(seconds) || 0);
         return `<span aria-hidden="true">⏱</span>`
             + `<span class="font-mono tabular-nums">${this.formatTimer(secs)}</span>`
             + `<span class="font-semibold">Отдых</span>`;
     },

     // Render the Timer tab panel content for an exercise card: inline timer controls
     // (mode toggle, presets, active timer countdown/stopwatch, progress bar, stop/save)
     // plus history of measured rest times per completed set.
     renderTimerPanel(exercise) {
         const sets = exercise.sets || [];
         const sess = this.currentSession;
         const activeExId = this.activeRestExerciseId || (this.activeRestForSetId != null && sess ? this.findExerciseOfSet(sess, this.activeRestForSetId)?.exercise?.id : null);
         const timerActive = (this.activeRestForSetId != null || this.restTimerStartTime != null) &&
             (activeExId == null || String(activeExId) === String(exercise.id));
         const mode = this.restTimerMode || this.getStoredRestTimerMode();
         const currentPreset = this.restTimerPresetSeconds || this.getStoredRestTimerPreset();
         const presetValues = [30, 60, 90, 120, 180];
         const activePreset = presetValues.includes(currentPreset) ? currentPreset : null;

let html = `
              <div class="space-y-1 p-1">
                 <div class="relative flex rounded-md glass p-0.5 gap-0.5">
                     <span class="absolute inset-y-0.5 w-[calc(50%-2px)] bg-primary-600 rounded-[6px] shadow-[0_2px_4px_rgba(132,204,22,0.4)] transition-transform duration-200 ease-out ${mode === 'stopwatch' ? 'translate-x-full' : 'translate-x-0'}"></span>
                     <button type="button" data-action="rest-timer-mode" data-mode="timer"
                             class="relative z-10 flex-1 py-1 px-1.5 rounded-[6px] text-[10px] font-semibold transition-all duration-200 ${mode === 'timer' ? 'text-white shadow-sm' : 'text-surface-600 dark:text-surface-300'}"
                             aria-pressed="${mode === 'timer'}">
                         Таймер
                     </button>
                     <button type="button" data-action="rest-timer-mode" data-mode="stopwatch"
                             class="relative z-10 flex-1 py-1 px-1.5 rounded-[6px] text-[10px] font-semibold transition-all duration-200 ${mode === 'stopwatch' ? 'text-white shadow-sm' : 'text-surface-600 dark:text-surface-300'}"
                             aria-pressed="${mode === 'stopwatch'}">
                         Секундомер
                     </button>
                 </div>
         `;

          const showPresets = true;
          if (showPresets) {
              const presets = [30, 60, 90, 120, 180];
             const presetLabels = { 30: '30с', 60: '1м', 90: '1.5м', 120: '2м', 180: '3м' };
             html += `
                 <div class="flex items-center gap-1.5 overflow-x-auto scrollbar-hide pb-1" data-timer-presets>
                     ${presets.map(sec => `
                         <button type="button" data-action="rest-timer-preset" data-preset="${sec}"
                                 class="flex-shrink-0 px-2.5 py-1 rounded-md text-[10px] font-semibold transition-colors ${activePreset === sec 
                                     ? 'bg-primary-600 text-white dark:bg-primary-500 dark:text-zinc-950 shadow-[0_0_0_1px_rgba(132,204,22,0.5)] shadow-sm' 
                                     : 'bg-white/5 dark:bg-white/10 text-surface-600 dark:text-surface-300 hover:bg-white/10 dark:hover:bg-white/20'}"
                                 aria-pressed="${activePreset === sec}">
                             ${presetLabels[sec] || (sec + 'с')}
                         </button>
                     `).join('')}
                     <div class="flex-shrink-0 flex items-center gap-1" data-timer-custom>
                         <input type="number" min="1" max="600" data-action="rest-timer-custom"
                                value="${currentPreset}" placeholder="Сек"
                                class="w-14 glass-input rounded-md px-2 py-1 text-[10px] font-mono tabular-nums text-center">
                         <span class="text-[10px] text-surface-500 whitespace-nowrap">сек</span>
                     </div>
                 </div>
             `;
         }

         let timerDisplayHtml = '';
         const displayValue = mode === 'stopwatch' ? '00:00' : this.formatTimer(currentPreset);

         if (timerActive) {
             const isOvertime = this.restTimerOvertime === true;
             timerDisplayHtml = `
                 <div class="p-1 rounded-md glass flex flex-col items-center justify-center space-y-0.5">
                     <div class="flex items-baseline gap-0.5 font-mono text-lg font-bold tabular-nums ${isOvertime ? 'text-rose-500 dark:text-rose-400 animate-pulse' : 'text-lime-400 dark:text-lime-300'}">
                         <span id="rest-timer-remaining-${exercise.id}">00:00</span>
                         <span class="text-[8px] font-normal text-surface-400" id="rest-timer-ms-${exercise.id}">00</span>
                     </div>
                     <div class="w-full bg-surface-200 dark:bg-zinc-800 h-1 rounded-full overflow-hidden" id="rest-timer-progress-wrap-${exercise.id}">
                         <div class="h-full bg-lime-400 dark:bg-lime-300 transition-all duration-100" id="rest-timer-progress-${exercise.id}" style="width: 0%"></div>
                     </div>
                     <button type="button" data-action="dismiss-rest-timer"
                             class="w-full py-1 bg-primary-600 hover:bg-primary-700 text-white dark:bg-primary-500 dark:hover:bg-primary-600 rounded-md font-semibold text-[10px] transition-colors">
                         Готов / Сохранить
                     </button>
                 </div>
             `;
         } else {
             timerDisplayHtml = `
                 <div class="p-1 rounded-md glass flex flex-col items-center justify-center space-y-0.5">
                     <div class="flex items-baseline gap-0.5 font-mono text-lg font-bold tabular-nums text-lime-400 dark:text-lime-300">
                         <span id="rest-timer-remaining-${exercise.id}">${displayValue}</span>
                         <span class="text-[8px] font-normal text-surface-400" id="rest-timer-ms-${exercise.id}">00</span>
                     </div>
                     <button type="button" data-action="start-rest-timer" data-ex-id="${exercise.id}"
                             class="w-full py-1 bg-lime-600 hover:bg-lime-700 text-white dark:bg-primary-500 dark:hover:bg-primary-600 rounded-md font-semibold text-[10px] transition-colors">
                         Старт
                     </button>
                 </div>
             `;
         }
         html += `<div data-timer-display data-timer-panel-ex-id="${exercise.id}">${timerDisplayHtml}</div>`;

         html += '</div>';
         return html;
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
      const card = cardElement?.closest?.('[data-exercise-id]') || cardElement || document.querySelector(`[data-exercise-id="${exerciseId}"]`) || document.querySelector('.workout-card');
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
         const card = container?.querySelector(`[data-exercise-id="${exerciseId}"]`) || document.querySelector(`[data-exercise-id="${exerciseId}"]`);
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
        return `<div class="rest-time-inline flex items-center gap-1 ml-4 mt-0.5 text-[10px] text-surface-500 dark:text-surface-400 font-mono tabular-nums">`
            + `<span aria-hidden="true">⏱</span>`
            + `<span class="font-semibold text-surface-600 dark:text-surface-300">Отдых:</span>`
            + `<span class="font-mono tabular-nums">${this.formatTimer(set.rest_time_seconds)}</span>`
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
            wrapper.className = 'rest-time-inline flex items-center gap-1 ml-4 mt-0.5 text-[10px] text-surface-500 dark:text-surface-400 font-mono tabular-nums';
            wrapper.innerHTML = `<span aria-hidden="true">⏱</span>`
                + `<span class="font-semibold text-surface-600 dark:text-surface-300">Отдых:</span>`
                + `<span class="font-mono tabular-nums">${this.formatTimer(seconds)}</span>`;
            row.parentNode.insertBefore(wrapper, row.nextSibling);
        }
    },
};
