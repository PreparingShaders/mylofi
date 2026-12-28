/**
 * AI Synergy widget, readiness gate, weight tile and report modal.
 *
 * Methods are mixed into the `Nutrition` singleton, so `this._state`,
 * `this.todayISO` and the sibling renderers resolve exactly as before.
 */
import { API } from '../api.js';
import { Components } from '../components.js';
import { clientTimezone } from '../utils.js';

const REASON_LABELS = {
    no_weight: 'Укажи стартовый вес',
    interval_elapsed: 'Вес сегодня',
    only_weight_missing: 'Для отчёта не хватает только веса',
};

/** True only for a real YYYY-MM-DD calendar day (rejects Feb 31 etc.). */
function isValidIsoCalendarDate(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
    if (!match) return false;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(year, month - 1, day, 12, 0, 0, 0);
    return date.getFullYear() === year
        && date.getMonth() === month - 1
        && date.getDate() === day;
}

export const synergyMethods = {
    aiSynergyTimezone() {
        const { offsetMinutes } = clientTimezone();
        return offsetMinutes;
    },

    /** GET /ai/synergy/readiness for the currently selected period. */
    aiSynergyReadinessEndpoint(period = this._state.aiSynergy.period) {
        let endpoint;
        if (period === 'custom') {
            const { start, end } = this._state.aiSynergy.customRange;
            if (!start || !end) return null;
            endpoint = `/ai/synergy/readiness?start_date=${encodeURIComponent(start)}&end_date=${encodeURIComponent(end)}`;
        } else {
            endpoint = `/ai/synergy/readiness?period_days=${encodeURIComponent(period)}`;
        }
        return this.withTimezone(endpoint);
    },

    async loadAiSynergyReadiness({ skipRender = false } = {}) {
        const user = this.app?.state?.user || {};
        if (this._state.ui.selectedPeriod !== 'day' || !user.is_premium) {
            this._state.aiSynergy.readiness = null;
            this._state.aiSynergy.readinessLoading = false;
            this.syncWeightTile(null);
            return null;
        }
        const period = this._state.aiSynergy.period;
        const endpoint = this.aiSynergyReadinessEndpoint(period);
        if (!endpoint) return null;
        const token = this.app?.state?.tokens?.access;
        if (!token) return null;

        this._state.aiSynergy.readinessLoading = true;
        try {
            const readiness = await API.getFresh(endpoint, token);
            // A slow answer for a previous period must not overwrite the one
            // the user switched to.
            if (this._state.aiSynergy.period !== period) return null;
            this._state.aiSynergy.readiness = readiness;
            this.syncWeightTile(readiness?.weight_tile || null);
            this._state.aiSynergy.readinessLoading = false;
            if (!skipRender) {
                this.renderWeightTile();
                this.renderAiSynergyWidget();
            }
            return readiness;
        } catch (error) {
            // Keep the previous readiness: a network blip must not erase the
            // progress the user was just looking at.
            if (this._state.aiSynergy.period !== period) return null;
            this._state.aiSynergy.readinessLoading = false;
            console.warn('[Nutrition] Synergy readiness unavailable:', error?.message);
            if (!skipRender) this.renderWeightTile();
            return this._state.aiSynergy.readiness;
        }
    },

    syncWeightTile(tile) {
        const state = this._state.weightTile;
        if (!state) return;
        state.due = !!tile?.due;
        state.reason = tile?.reason || null;
        state.lastWeight = tile?.last_weight_kg ?? null;
        state.lastMeasuredOn = tile?.last_measured_on || null;
        state.snoozedUntil = tile?.snoozed_until || null;
        if (!state.due) {
            state.draftWeight = null;
            state.direction = null;
            state.exactEdited = false;
        } else if (state.draftWeight == null) {
            state.draftWeight = state.lastWeight;
            state.direction = null;
            state.exactEdited = false;
        }
    },

    weightTileHtml() {
        const tile = this._state.weightTile;
        if (!tile?.due) return '';
        const reason = REASON_LABELS[tile.reason] || 'Вес сегодня';
        return Components.weightTile({
            due: true,
            reason,
            reasonCode: tile.reason,
            lastWeight: tile.lastWeight,
            lastMeasuredOn: tile.lastMeasuredOn,
            snoozedUntil: tile.snoozedUntil,
            draftWeight: tile.draftWeight,
            direction: tile.direction,
        });
    },

    renderWeightTile() {
        const slot = this.app?.elements?.pageContent?.querySelector('[data-weight-tile-slot]');
        if (!slot) return;
        slot.innerHTML = this.weightTileHtml();
    },

    /** Keep the widget body/CTA aligned with the readiness response. */
    renderAiSynergyWidget() {
        const container = this.app?.elements?.pageContent;
        const existing = container?.querySelector('.ai-synergy-widget');
        if (!existing) return;

        const user = this.app.state.user || {};
        const html = Components.aiSynergyWidget({
            isPremium: !!user.is_premium,
            isRunning: this._state.aiSynergy.running,
            hasResult: !!this._state.aiSynergy.result,
            result: this._state.aiSynergy.result,
            readiness: this._state.aiSynergy.readiness,
            readinessLoading: this._state.aiSynergy.readinessLoading,
            period: this._state.aiSynergy.period,
            customStart: this._state.aiSynergy.customRange.start,
            customEnd: this._state.aiSynergy.customRange.end,
        });

        const host = document.createElement('div');
        host.innerHTML = html.trim();
        const fresh = host.firstElementChild;
        if (fresh) {
            existing.replaceWith(fresh);
            this.bindAiSynergyWidget();
        }
    },

    openAiSynergyChecklist() {
        if (!this._state.aiSynergy.readiness) return;
        this.closeAiSynergyChecklistSheet();
        const host = document.createElement('div');
        host.innerHTML = Components.aiSynergyReadinessSheet(
            this._state.aiSynergy.readiness,
            {
                period: this._state.aiSynergy.period,
                customStart: this._state.aiSynergy.customRange.start,
                customEnd: this._state.aiSynergy.customRange.end,
                todayISO: this.todayISO(),
            },
        ).trim();
        const modalEl = host.firstElementChild;
        if (!modalEl) return;
        document.body.appendChild(modalEl);
        this._readinessSheetEl = modalEl;
        document.body.classList.add('overflow-hidden');
        const filters = modalEl.querySelector('[data-ai-synergy-filters]');
        if (filters) this.bindAiSynergyFilters(filters);
        const onKeydown = (e) => {
            if (e.key === 'Escape') this.closeAiSynergyChecklistSheet();
        };
        document.addEventListener('keydown', onKeydown);
        modalEl._onKeydown = onKeydown;
    },

    closeAiSynergyChecklistSheet() {
        const modalEl = this._readinessSheetEl;
        if (!modalEl) return;
        if (modalEl._onKeydown) document.removeEventListener('keydown', modalEl._onKeydown);
        document.body.classList.remove('overflow-hidden');
        modalEl.remove();
        this._readinessSheetEl = null;
    },

    /** Latest sensible date for a backfill entry, never later than today. */
    synergyReadinessDateFallback() {
        const today = this.todayISO();
        const clamp = (value) => {
            const raw = String(value || '').slice(0, 10);
            if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return '';
            return raw > today ? today : raw;
        };
        const readiness = this._state.aiSynergy?.readiness;
        const periodEnd = clamp(readiness?.period?.end);
        if (periodEnd) return periodEnd;
        const missing = Array.isArray(readiness?.missing_nutrition_days)
            ? readiness.missing_nutrition_days
            : [];
        const missingDays = missing.map(clamp).filter(Boolean).sort();
        if (missingDays.length) return missingDays[missingDays.length - 1];
        return today;
    },

    resolveSynergyBackfillDate(dateISO) {
        const today = this.todayISO();
        const raw = String(dateISO || '').slice(0, 10);
        if (isValidIsoCalendarDate(raw)) {
            return raw > today ? today : raw;
        }
        return this.synergyReadinessDateFallback();
    },

    newSynergyClientId() {
        try {
            if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
                return crypto.randomUUID();
            }
        } catch (error) {
            // Fall through to a timestamp-based id.
        }
        return `synergy-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    },

    openSynergyWeightSheet(dateISO = null) {
        this.closeSynergyWeightSheet();
        const tile = this._state.weightTile;
        const today = this.todayISO();
        const measuredOn = this.resolveSynergyBackfillDate(dateISO);
        const host = document.createElement('div');
        host.innerHTML = Components.synergyWeightSheet({
            value: tile?.draftWeight ?? tile?.lastWeight ?? '',
            measuredOn,
            todayISO: today,
        }).trim();
        const modalEl = host.firstElementChild;
        if (!modalEl) return;
        document.body.appendChild(modalEl);
        this._weightSheetEl = modalEl;
        document.body.classList.add('overflow-hidden');
        const onKeydown = (e) => {
            if (e.key === 'Escape') this.closeSynergyWeightSheet();
        };
        document.addEventListener('keydown', onKeydown);
        modalEl._onKeydown = onKeydown;
    },

    closeSynergyWeightSheet() {
        const modalEl = this._weightSheetEl;
        if (!modalEl) return;
        if (modalEl._onKeydown) document.removeEventListener('keydown', modalEl._onKeydown);
        document.body.classList.remove('overflow-hidden');
        modalEl.remove();
        this._weightSheetEl = null;
    },

    openSynergyWorkoutSheet(dateISO = null) {
        this.closeSynergyWorkoutSheet();
        const today = this.todayISO();
        const date = this.resolveSynergyBackfillDate(dateISO);
        const host = document.createElement('div');
        host.innerHTML = Components.synergyWorkoutSheet({
            date,
            todayISO: today,
        }).trim();
        const modalEl = host.firstElementChild;
        if (!modalEl) return;
        document.body.appendChild(modalEl);
        this._workoutSheetEl = modalEl;
        document.body.classList.add('overflow-hidden');

        const kindButtons = Array.from(modalEl.querySelectorAll('[data-synergy-workout-kind]'));
        const syncKind = (kind) => {
            modalEl.dataset.synergyWorkoutKind = kind;
            kindButtons.forEach((btn) => {
                const active = (btn.dataset.synergyWorkoutKind === 'cardio' ? 'cardio' : 'strength') === kind;
                btn.setAttribute('aria-pressed', String(active));
                btn.classList.toggle('is-active', active);
            });
            const strength = modalEl.querySelector('[data-workout-strength-fields]');
            const cardio = modalEl.querySelector('[data-workout-cardio-fields]');
            if (strength) strength.hidden = kind !== 'strength';
            if (cardio) cardio.hidden = kind !== 'cardio';
            const nameInput = modalEl.querySelector('[data-synergy-workout-name]');
            if (nameInput) {
                nameInput.placeholder = kind === 'cardio' ? 'Кардио' : 'Силовая тренировка';
            }
        };
        kindButtons.forEach((btn) => {
            btn.addEventListener('click', () => {
                syncKind(btn.dataset.synergyWorkoutKind === 'cardio' ? 'cardio' : 'strength');
            });
        });
        const initialKind = kindButtons
            .find((btn) => btn.getAttribute('aria-pressed') === 'true')
            ?.dataset.synergyWorkoutKind || 'strength';
        syncKind(initialKind === 'cardio' ? 'cardio' : 'strength');

        const onKeydown = (e) => {
            if (e.key === 'Escape') this.closeSynergyWorkoutSheet();
        };
        document.addEventListener('keydown', onKeydown);
        modalEl._onKeydown = onKeydown;
    },

    closeSynergyWorkoutSheet() {
        const modalEl = this._workoutSheetEl;
        if (!modalEl) return;
        if (modalEl._onKeydown) document.removeEventListener('keydown', modalEl._onKeydown);
        document.body.classList.remove('overflow-hidden');
        modalEl.remove();
        this._workoutSheetEl = null;
    },

    stepWeight(delta) {
        const tile = this._state.weightTile;
        if (!tile) return;
        const step = Number(delta) || 0.1;
        let current = Number(tile.draftWeight);
        if (!Number.isFinite(current) || current <= 0) {
            current = tile.lastWeight != null ? Number(tile.lastWeight) : 30;
        }
        current = Math.round((current + step) * 10) / 10;
        current = Math.max(30, Math.min(300, current));
        tile.draftWeight = current;
        tile.direction = null;
        tile.exactEdited = true;
        this.renderWeightTile();
    },

    setWeightDirection(direction) {
        const tile = this._state.weightTile;
        if (!tile) return;
        tile.direction = tile.direction === direction ? null : direction;
        if (tile.direction) tile.exactEdited = false;
        this.renderWeightTile();
    },

    async saveSynergyWeight() {
        const tile = this._state.weightTile;
        if (!tile) return;
        const payload = {
            measured_on: this.todayISO(),
        };
        const offset = this.aiSynergyTimezone();
        if (offset != null) payload.tz_offset = offset;

        if (tile.direction) {
            payload.direction = tile.direction;
        } else {
            const weight = Number(tile.draftWeight);
            if (!Number.isFinite(weight) || weight < 30 || weight > 300) {
                this.app.showToast('Вес должен быть в диапазоне 30–300 кг', 'error');
                this.openSynergyWeightSheet(this.todayISO());
                return;
            }
            payload.weight_kg = Math.round(weight * 10) / 10;
        }

        try {
            const saved = await API.post('/users/me/weight', payload, this.app.state.tokens.access);
            if (saved?.weight_kg != null && this.app.state.user) {
                this.app.state.user.weight_kg = saved.weight_kg;
            }
            this.app.showToast('Вес сохранён', 'success');
            tile.due = false;
            this.renderWeightTile();
            await this.loadAiSynergyReadiness();
        } catch (error) {
            this.app.showToast(
                error?.data?.detail || error?.message || 'Не удалось сохранить вес',
                'error',
            );
        }
    },

    async saveSynergyWeightSheet() {
        const modalEl = this._weightSheetEl;
        if (!modalEl) return;
        const weight = Number(modalEl.querySelector('[data-synergy-weight-input]')?.value);
        const today = this.todayISO();
        const measuredOn = modalEl.querySelector('[data-synergy-weight-date]')?.value || today;
        if (!Number.isFinite(weight) || weight < 30 || weight > 300) {
            this.app.showToast('Вес должен быть в диапазоне 30–300 кг', 'error');
            return;
        }
        if (!isValidIsoCalendarDate(measuredOn)) {
            this.app.showToast('Укажите корректную дату взвешивания', 'error');
            return;
        }
        if (measuredOn > today) {
            this.app.showToast('Дата взвешивания не может быть в будущем', 'error');
            return;
        }
        const payload = {
            weight_kg: Math.round(weight * 10) / 10,
            measured_on: measuredOn,
        };
        const offset = this.aiSynergyTimezone();
        if (offset != null) payload.tz_offset = offset;
        try {
            const saved = await API.post('/users/me/weight', payload, this.app.state.tokens.access);
            if (saved?.weight_kg != null && this.app.state.user) {
                this.app.state.user.weight_kg = saved.weight_kg;
            }
            this.closeSynergyWeightSheet();
            this.app.showToast('Вес сохранён', 'success');
            // A backdated weighing fills the report period but is not today's
            // weighing, so the daily weight tile stays due.
            if (measuredOn === today && this._state.weightTile) {
                this._state.weightTile.due = false;
            }
            this.renderWeightTile();
            await this.loadAiSynergyReadiness();
        } catch (error) {
            this.app.showToast(
                error?.data?.detail || error?.message || 'Не удалось сохранить вес',
                'error',
            );
        }
    },

    async saveSynergyWorkoutSheet() {
        const modalEl = this._workoutSheetEl;
        if (!modalEl) return;
        const token = this.app?.state?.tokens?.access;
        if (!token) {
            this.app.showToast('Сначала войдите в аккаунт', 'info');
            return;
        }
        const today = this.todayISO();
        const dateRaw = (modalEl.querySelector('[data-synergy-workout-date]')?.value || '').trim();
        if (!isValidIsoCalendarDate(dateRaw)) {
            this.app.showToast('Укажите корректную дату тренировки', 'error');
            return;
        }
        if (dateRaw > today) {
            this.app.showToast('Дата тренировки не может быть в будущем', 'error');
            return;
        }
        const parsePositiveInt = (value) => {
            if (value == null || String(value).trim() === '') return NaN;
            const parsed = Number(value);
            return Number.isInteger(parsed) ? parsed : NaN;
        };
        const durationMin = parsePositiveInt(
            modalEl.querySelector('[data-synergy-workout-duration]')?.value,
        );
        if (!Number.isFinite(durationMin) || durationMin < 10 || durationMin > 1440) {
            this.app.showToast('Длительность должна быть от 10 до 1440 минут', 'error');
            return;
        }
        const activeKind = modalEl.querySelector('[data-synergy-workout-kind][aria-pressed="true"]')
            ?.dataset.synergyWorkoutKind
            || modalEl.dataset.synergyWorkoutKind
            || 'strength';
        const kind = activeKind === 'cardio' ? 'cardio' : 'strength';
        const nameInput = modalEl.querySelector('[data-synergy-workout-name]');
        const name = (nameInput?.value || '').trim()
            || (kind === 'cardio' ? 'Кардио' : 'Силовая тренировка');

        let exercises;
        if (kind === 'cardio') {
            const cardioName = (modalEl.querySelector('[data-synergy-cardio-name]')?.value || '').trim()
                || 'Кардио';
            exercises = [{
                name: cardioName,
                catalog_id: null,
                order: 0,
                exercise_type: 'duration_distance',
                sets: [{
                    set_number: 1,
                    is_completed: true,
                    set_type: 'normal',
                    duration_seconds: durationMin * 60,
                }],
            }];
        } else {
            const rows = Array.from(modalEl.querySelectorAll(
                '[data-workout-strength-fields] [data-synergy-exercise-row]',
            ));
            const parsed = [];
            rows.forEach((row) => {
                const exerciseName = (row.querySelector('[data-synergy-exercise-name]')?.value || '').trim();
                if (!exerciseName) return;
                parsed.push({
                    name: exerciseName,
                    sets: parsePositiveInt(row.querySelector('[data-synergy-exercise-sets]')?.value),
                    reps: parsePositiveInt(row.querySelector('[data-synergy-exercise-reps]')?.value),
                });
            });
            if (parsed.length < 3) {
                this.app.showToast('Для силовой тренировки нужно минимум 3 упражнения', 'error');
                return;
            }
            for (const item of parsed) {
                if (!Number.isFinite(item.sets) || item.sets < 1 || item.sets > 20) {
                    this.app.showToast('В каждом упражнении должно быть от 1 до 20 подходов', 'error');
                    return;
                }
                if (!Number.isFinite(item.reps) || item.reps < 1 || item.reps > 500) {
                    this.app.showToast('В каждом упражнении должно быть от 1 до 500 повторений', 'error');
                    return;
                }
            }
            const totalSets = parsed.reduce((sum, item) => sum + item.sets, 0);
            if (totalSets < 6) {
                this.app.showToast(
                    `Нужно минимум 6 рабочих подходов (сейчас ${totalSets})`,
                    'error',
                );
                return;
            }
            exercises = parsed.map((item, index) => ({
                name: item.name,
                catalog_id: null,
                order: index,
                exercise_type: 'weight_reps',
                sets: Array.from({ length: item.sets }, (_, setIndex) => ({
                    set_number: setIndex + 1,
                    weight_kg: null,
                    reps: item.reps,
                    is_completed: true,
                    set_type: 'normal',
                })),
            }));
        }

        const [year, month, day] = dateRaw.split('-').map(Number);
        const now = new Date();
        const started = new Date(year, month - 1, day, now.getHours(), now.getMinutes(), 0, 0);
        const completed = new Date(started.getTime() + durationMin * 60000);
        const payload = {
            name,
            client_session_id: this.newSynergyClientId(),
            started_at: started.toISOString(),
            completed_at: completed.toISOString(),
            duration_seconds: durationMin * 60,
            exercises,
        };
        try {
            await API.post('/workouts/sessions/sync-offline', payload, token);
            this.closeSynergyWorkoutSheet();
            this.app.showToast('Тренировка добавлена', 'success');
            await this.loadAiSynergyReadiness();
        } catch (error) {
            this.app.showToast(
                error?.data?.detail || error?.message || 'Не удалось сохранить тренировку',
                'error',
            );
        }
    },

    async snoozeWeightTile(note) {
        const tile = this._state.weightTile;
        if (!tile) return;
        const payload = { kind: 'weight_snooze', note };
        const offset = this.aiSynergyTimezone();
        if (offset != null) payload.tz_offset = offset;
        try {
            const response = await API.post(
                '/ai/synergy/checkin',
                payload,
                this.app.state.tokens.access,
            );
            tile.due = false;
            tile.snoozedUntil = response?.snoozed_until || null;
            this.renderWeightTile();
        } catch (error) {
            this.app.showToast(
                error?.data?.detail || error?.message || 'Не удалось отложить',
                'error',
            );
        }
    },

    async saveSynergyCheckin(kind, extra = {}) {
        const payload = { kind, ...extra };
        if (!payload.start_date && !payload.end_date) {
            const requestData = this.getAiSynergyRequestData();
            if (requestData) Object.assign(payload, requestData);
        }
        const offset = this.aiSynergyTimezone();
        if (offset != null) payload.tz_offset = offset;
        try {
            const response = await API.post(
                '/ai/synergy/checkin',
                payload,
                this.app.state.tokens.access,
            );
            this.app.showToast('Отмечено', 'success');
            await this.loadAiSynergyReadiness();
            if (this._readinessSheetEl) {
                this.closeAiSynergyChecklistSheet();
                this.openAiSynergyChecklist();
            }
            return response;
        } catch (error) {
            this.app.showToast(
                error?.data?.detail || error?.message || 'Не удалось сохранить отметку',
                'error',
            );
            return null;
        }
    },

    async saveSynergyPause() {
        const sheet = this._readinessSheetEl || document;
        const kind = sheet.querySelector('[data-pause-kind][aria-pressed="true"]')?.dataset.pauseKind || 'pause';
        const start = sheet.querySelector('[data-pause-start]')?.value || this.todayISO();
        const indefinite = !!sheet.querySelector('[data-pause-indefinite]')?.checked;
        const end = indefinite ? null : (sheet.querySelector('[data-pause-end]')?.value || null);
        const extra = { start_date: start };
        if (end) extra.end_date = end;
        return this.saveSynergyCheckin(kind, extra);
    },

    async openPastAiSynergyReport() {
        const result = await this.fetchSavedAiSynergyReport();
        if (!result) {
            this.app.showToast('Прошлый отчёт не найден', 'info');
            return;
        }
        this._state.aiSynergy.result = result;
        this.closeAiSynergyChecklistSheet();
        this.openAiSynergyModal(result);
    },

    /** Fetch the latest saved synergy report so state survives page reloads. */
    async loadAiSynergyReport() {
        if (this._state.ui.selectedPeriod !== 'day') return null;
        const user = this.app.state.user || {};
        if (!user?.is_premium) {
            this._state.aiSynergy.result = null;
            return null;
        }
        const period = this._state.aiSynergy.period;
        const customStart = this._state.aiSynergy.customRange.start;
        const customEnd = this._state.aiSynergy.customRange.end;

        try {
            const result = await this.fetchSavedAiSynergyReport(period);
            // The period may have changed while the request was in flight;
            // a late answer must not overwrite the newly selected window.
            if (this._state.aiSynergy.period !== period) return null;
            if (period === 'custom'
                && (this._state.aiSynergy.customRange.start !== customStart
                    || this._state.aiSynergy.customRange.end !== customEnd)) {
                return null;
            }
            this._state.aiSynergy.result = result;
            return result;
        } catch (error) {
            console.warn('[Nutrition] Saved synergy report unavailable:', error?.message);
            if (this._state.aiSynergy.period === period) {
                this._state.aiSynergy.result = null;
            }
            return null;
        }
    },

    /** Shape a saved-report payload into the object the widget/modal expect. */
    aiSynergyResultFromSaved(data) {
        if (!data || !data.available || !data.verdict) return null;
        return {
            success: true,
            status: data.status || 'ready',
            readiness: data.readiness,
            confidence: data.confidence,
            report_level: data.report_level || 'full',
            analyzed_at: data.analyzed_at,
            period_days: data.period_days,
            period_type: data.period_type,
            start_date: data.start_date || null,
            end_date: data.end_date || null,
            metrics_snapshot: data.metrics_snapshot || {},
            data_quality: data.data_quality || {},
            weight: data.weight || null,
            daily_summaries: data.daily_summaries || [],
            workout_summaries: data.workout_summaries || [],
            summaries_used: data.summaries_used || {},
            verdict: data.verdict,
        };
    },

    /** Saved-report endpoint for one period, mirroring the server bucket key. */
    aiSynergyReportEndpoint(period = this._state.aiSynergy.period) {
        let endpoint = period === 'custom'
            ? '/ai/synergy?period_type=custom'
            : `/ai/synergy?period_days=${encodeURIComponent(period)}`;
        if (period === 'custom') {
            const { start, end } = this._state.aiSynergy.customRange;
            if (start && end) {
                endpoint += `&start_date=${encodeURIComponent(start)}&end_date=${encodeURIComponent(end)}`;
            }
        }
        return this.withTimezone(endpoint);
    },

    /** Fetch the saved report for a period (defaults to the selected one). */
    async fetchSavedAiSynergyReport(period = this._state.aiSynergy.period) {
        const token = this.app.state.tokens.access;
        if (!token) return null;
        try {
            const data = await API.dedupeGet(this.aiSynergyReportEndpoint(period), token);
            const result = this.aiSynergyResultFromSaved(data);
            if (result) {
                this.saveAiSynergySnapshot(period, result);
                return result;
            }
            const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
            return offline ? this.loadAiSynergySnapshot(period) : null;
        } catch (error) {
            const snapshot = this.loadAiSynergySnapshot(period);
            if (snapshot) {
                console.warn('[Nutrition] Serving saved synergy snapshot after failed request');
            }
            return snapshot;
        }
    },

    /** Per-user/per-period snapshot of the last report that had a verdict. */
    aiSynergySnapshotKey(period = this._state.aiSynergy.period) {
        const userId = this.app.state.user?.id ?? 'anon';
        if (period === 'custom') {
            const { start, end } = this._state.aiSynergy.customRange;
            return `synergy_snapshot:${userId}:custom:${start || ''}:${end || ''}`;
        }
        return `synergy_snapshot:${userId}:${period}`;
    },

    saveAiSynergySnapshot(period, result) {
        if (!result?.verdict) return;
        try {
            localStorage.setItem(
                this.aiSynergySnapshotKey(period),
                JSON.stringify({ savedAt: Date.now(), result }),
            );
        } catch (error) {
            // Ignore a blocked/full localStorage.
        }
    },

    loadAiSynergySnapshot(period) {
        try {
            const raw = localStorage.getItem(this.aiSynergySnapshotKey(period));
            if (!raw) return null;
            const entry = JSON.parse(raw);
            if (!entry?.result?.verdict) return null;
            if (Date.now() - (entry.savedAt || 0) > 30 * 24 * 60 * 60 * 1000) {
                localStorage.removeItem(this.aiSynergySnapshotKey(period));
                return null;
            }
            return entry.result;
        } catch (error) {
            return null;
        }
    },

    /** Populate the widget from a saved report without a model call. */
    setAiSynergyResultFromSaved(payload) {
        this._state.aiSynergy.result = payload;
        this.saveAiSynergySnapshot(this._state.aiSynergy.period, payload);
        this._state.aiSynergy.running = false;
        this.renderAiSynergyWidget();
    },

    /**
     * Request payload describing the selected period: either a day count
     * (7 / 14 / 30) or explicit dates for a custom window.
     */
    getAiSynergyRequestData() {
        if (this._state.aiSynergy.period === 'custom') {
            const start = this._state.aiSynergy.customRange.start;
            const end = this._state.aiSynergy.customRange.end;
            if (start && end) return { start_date: start, end_date: end };
            if (start) return { start_date: start, end_date: start };
            if (end) return { start_date: end, end_date: end };
            return null;
        }
        return { period_days: Number(this._state.aiSynergy.period) };
    },

    /**
     * Legacy helper: reports now live under period_days, but this keeps any
     * older caller from deriving a colliding week/month bucket.
     */
    getAiSynergyPeriodType(period = this._state.aiSynergy.period) {
        if (period === 'custom') return 'custom';
        const periodDays = Number(period);
        return periodDays >= 30 ? 'month' : 'week';
    },

    /** Period chip handler: update the model and refresh everything that follows. */
    selectAiSynergyPeriod(period) {
        if (this._state.aiSynergy.running) return;
        if (period === 'custom' && this._state.aiSynergy.period !== 'custom') {
            this._state.aiSynergy.customRange = { start: this.todayISO(), end: this.todayISO() };
        }
        this._state.aiSynergy.period = period;
        // Do not show progress or a report that belongs to another window
        // while the new readiness/report requests are in flight.
        this._state.aiSynergy.result = null;
        this._state.aiSynergy.readiness = null;
        this._state.aiSynergy.readinessLoading = true;
        this.syncWeightTile(null);
        this.rerenderAiSynergyFilters();
        this.renderAiSynergyWidget();
        this.renderWeightTile();
        const sheetWasOpen = !!this._readinessSheetEl;
        this.loadAiSynergyReadiness().then(() => {
            if (sheetWasOpen && this._readinessSheetEl) {
                this.closeAiSynergyChecklistSheet();
                this.openAiSynergyChecklist();
            }
        });
        this.loadAiSynergyReport().then(() => this.renderAiSynergyWidget());
        if (this._state.modals.aiSynergyModal) {
            this.refreshOpenAiSynergyReport().catch((error) =>
                console.warn('[Nutrition] Synergy period refresh failed:', error?.message));
        }
    },

    /** Re-load the report shown in the open modal for the newly selected period. */
    async refreshOpenAiSynergyReport() {
        const period = this._state.aiSynergy.period;
        let result = null;
        try {
            result = await this.fetchSavedAiSynergyReport(period);
        } catch (error) {
            console.warn('[Nutrition] Saved synergy report unavailable:', error?.message);
        }
        if (!this._state.modals.aiSynergyModal || this._state.aiSynergy.period !== period) return;

        this._state.aiSynergy.result = result;
        this.renderAiSynergyWidget();
        this.openAiSynergyModal(result);
    },

    /** Re-renders the single open filter block from the current model. */
    rerenderAiSynergyFilters() {
        const existing = document.querySelector('[data-ai-synergy-filters]');
        if (!existing) return;
        const host = document.createElement('div');
        host.innerHTML = Components.aiSynergyFilters({
            period: this._state.aiSynergy.period,
            customStart: this._state.aiSynergy.customRange.start,
            customEnd: this._state.aiSynergy.customRange.end,
            todayISO: this.todayISO(),
            note: Components.aiSynergyPeriodNote(this._state.aiSynergy.period),
        }).trim();
        const fresh = host.firstElementChild;
        if (!fresh) return;
        existing.replaceWith(fresh);
        this.bindAiSynergyFilters(fresh);
    },

    /** Binds the period chips and custom date inputs within *root*. */
    bindAiSynergyFilters(root) {
        const scope = root || document;
        scope.querySelectorAll('[data-action="ai-synergy-period"]').forEach((btn) => {
            btn.onclick = () => this.selectAiSynergyPeriod(btn.dataset.period);
        });
        scope.querySelectorAll('[data-ai-synergy-date]').forEach((input) => {
            input.addEventListener('input', () => this.syncAiSynergyCustomRange());
            input.addEventListener('change', () => {
                this.syncAiSynergyCustomRange();
                this.loadAiSynergyReadiness();
                if (this._state.modals.aiSynergyModal) {
                    this.refreshOpenAiSynergyReport().catch((error) =>
                        console.warn('[Nutrition] Synergy range refresh failed:', error?.message));
                }
            });
        });
    },

    /** Reads the custom date inputs back into the model. */
    syncAiSynergyCustomRange() {
        const scope = document.querySelector('[data-ai-synergy-filters]')
            || this.app.elements.pageContent;
        const startInput = scope.querySelector('[data-ai-synergy-date="start"]');
        const endInput = scope.querySelector('[data-ai-synergy-date="end"]');
        const start = startInput?.value ?? '';
        const end = endInput?.value ?? '';
        this._state.aiSynergy.customRange = { start, end };

        const errorEl = scope.querySelector('[data-ai-synergy-range-error]');
        if (start && end) {
            const startDate = new Date(start + 'T00:00:00Z');
            const endDate = new Date(end + 'T00:00:00Z');
            const diffDays = Math.ceil((endDate - startDate) / (1000 * 60 * 60 * 24));
            const isInvalid = diffDays > 90;
            startInput?.classList.toggle('border-red-500', isInvalid);
            endInput?.classList.toggle('border-red-500', isInvalid);
            if (errorEl) errorEl.hidden = !isInvalid;
        } else {
            startInput?.classList.remove('border-red-500');
            endInput?.classList.remove('border-red-500');
            if (errorEl) errorEl.hidden = true;
        }
    },

    /** Swaps the widget into the running (spinner) state. */
    setAiSynergyRunning(running) {
        this._state.aiSynergy.running = running;
        this.renderAiSynergyWidget();
    },

    /** Renders the analysis verdict inside the widget after the API answers. */
    setAiSynergyResult(payload) {
        this._state.aiSynergy.result = payload;
        this.saveAiSynergySnapshot(this._state.aiSynergy.period, payload);
        this._state.aiSynergy.running = false;
        this.loadAiSynergyReadiness();
        this.renderAiSynergyWidget();
    },

    /** Open the full-screen AI Synergy modal for a report (defaults to the saved one). */
    openAiSynergyModal(result = this._state.aiSynergy.result) {
        this.closeAiSynergyModal();

        const user = this.app.state.user || {};
        const html = Components.aiSynergyModal(result, {
            targets: {
                calories: user.target_calories,
                protein: user.target_protein_g,
            },
            period: this._state.aiSynergy.period,
            customStart: this._state.aiSynergy.customRange.start,
            customEnd: this._state.aiSynergy.customRange.end,
            todayISO: this.todayISO(),
            readiness: this._state.aiSynergy.readiness,
        });
        const host = document.createElement('div');
        host.innerHTML = html.trim();
        const modalEl = host.firstElementChild;
        document.body.appendChild(modalEl);

        this._state.modals.aiSynergyModal = modalEl;

        const filters = modalEl.querySelector('[data-ai-synergy-filters]');
        if (filters) this.bindAiSynergyFilters(filters);

        document.body.classList.add('overflow-hidden');

        const onKeydown = (e) => {
            if (e.key === 'Escape') this.closeAiSynergyModal();
        };
        document.addEventListener('keydown', onKeydown);
        modalEl._onKeydown = onKeydown;

        modalEl.addEventListener('click', (e) => {
            if (e.target === modalEl || e.target.classList.contains('ai-synergy-modal__backdrop')) {
                this.closeAiSynergyModal();
            }
        });
    },

    /** Close the full-screen AI Synergy modal. */
    closeAiSynergyModal() {
        if (!this._state.modals.aiSynergyModal) return;

        const onKeydown = this._state.modals.aiSynergyModal._onKeydown;
        if (onKeydown) {
            document.removeEventListener('keydown', onKeydown);
        }

        document.body.classList.remove('overflow-hidden');
        this._state.modals.aiSynergyModal.remove();
        this._state.modals.aiSynergyModal = null;
    },

    /** The widget action buttons are routed through the document-level listener. */
    bindAiSynergyWidget() {
        // Intentionally empty: see the note above.
    },
};
