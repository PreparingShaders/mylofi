/**
 * Anthropometrics modal: opening it, reading the form back, the live target
 * preview and the save.
 *
 * The sheet has two target modes. «По формуле» mirrors the API's Mifflin-St
 * Jeor calculation, «Своя норма» stores the user's own KBZhU verbatim. Both
 * modes write through the same endpoint, so the preview and the save read the
 * mode from the same place.
 *
 * Methods are mixed into the `Profile` singleton, so `this._anthroState`,
 * `this.user` and `this.render` resolve exactly as before.
 */
import { API } from '../api.js';
import { Components } from '../components.js';
import { Utils } from '../utils.js';
import { renderTargetPreview } from './helpers.js';

const MANUAL_LIMITS = {
    calories: [500, 10000],
    protein: [0, 1000],
    fat: [0, 1000],
    carbs: [0, 1500],
};

export const anthroMethods = {
    openAnthropometricsModal() {
        // Guard on the closing element too, so a tap during the slide-out
        // animation cannot stack a second sheet on top of the first.
        if (this._anthroState || this._anthroClosing) return;

        const modalHtml = Components.anthropometricsModal(this.user || {});
        const modalContainer = document.createElement('div');
        modalContainer.innerHTML = modalHtml;
        const modalEl = modalContainer.firstElementChild;
        document.body.appendChild(modalEl);

        this._anthroState = {
            modalEl,
            panelEl: modalEl.querySelector('.drum-sheet-panel'),
            bodyWasLocked: document.body.classList.contains('overflow-hidden'),
        };
        document.body.classList.add('overflow-hidden');

        this.bindAnthropometricsModalEvents(modalEl);
        this.primeManualTargetFields();
        this.updateAnthropometricsPreview();
    },

    closeAnthropometricsModal() {
        if (!this._anthroState) return;

        const { modalEl, panelEl, onKeydown, bodyWasLocked } = this._anthroState;
        this._anthroState = null;
        if (onKeydown) {
            document.removeEventListener('keydown', onKeydown);
        }
        if (!bodyWasLocked) {
            document.body.classList.remove('overflow-hidden');
        }

        // Slide the panel back out before removing it, mirroring the drum sheet.
        panelEl?.classList.add('is-closing');
        modalEl.querySelector('.drum-sheet-backdrop')?.classList.add('is-closing');

        this._anthroClosing = modalEl;
        setTimeout(() => {
            modalEl.remove();
            if (this._anthroClosing === modalEl) {
                this._anthroClosing = null;
            }
        }, 220);
    },

    bindAnthropometricsModalEvents(modalEl) {
        const state = this._anthroState;

        // Backdrop closes the sheet; the ✕ button sits inside the panel and is
        // bound directly so panel clicks never bubble into the backdrop handler.
        modalEl.querySelector('.drum-sheet-backdrop')?.addEventListener('click', () => {
            this.closeAnthropometricsModal();
        });
        modalEl.querySelector('.drum-sheet-panel [data-action="close-anthropometrics-modal"]')?.addEventListener('click', () => {
            this.closeAnthropometricsModal();
        });

        const onKeydown = (e) => {
            if (e.key === 'Escape') this.closeAnthropometricsModal();
        };
        state.onKeydown = onKeydown;
        document.addEventListener('keydown', onKeydown);

        // Text and select inputs recalculate on every change.
        modalEl.querySelectorAll('[data-field]').forEach((input) => {
            input.addEventListener('input', () => this.updateAnthropometricsPreview());
            input.addEventListener('change', () => this.updateAnthropometricsPreview());
        });

        // Gender and goal chips are a single-select group each.
        modalEl.addEventListener('click', (e) => {
            const target = e.target.closest('[data-action="set-anthro-gender"], [data-action="set-anthro-goal"], [data-action="set-anthro-mode"]');
            if (!target || !modalEl.contains(target)) return;

            const action = target.getAttribute('data-action');
            modalEl.querySelectorAll(`[data-action="${action}"]`).forEach((other) => {
                other.setAttribute('aria-pressed', String(other === target));
            });

            if (action === 'set-anthro-mode' && target.dataset.mode === 'manual') {
                // Switching to manual starts from the formula numbers instead
                // of an empty form, so the user edits rather than retypes.
                this.primeManualTargetFields();
            }
            this.updateAnthropometricsPreview();
        });

        modalEl.querySelector('#anthro-submit')?.addEventListener('click', () => {
            this.saveAnthropometrics();
        });
    },

    getAnthropometricsMode(modalEl) {
        return modalEl.querySelector('[data-action="set-anthro-mode"][aria-pressed="true"]')?.dataset.mode || 'formula';
    },

    readAnthropometricsForm(modalEl) {
        const value = (name) => modalEl.querySelector(`[data-field="${name}"]`)?.value ?? '';
        return {
            mode: this.getAnthropometricsMode(modalEl),
            gender: modalEl.querySelector('[data-action="set-anthro-gender"][aria-pressed="true"]')?.dataset.value || 'male',
            goal: modalEl.querySelector('[data-action="set-anthro-goal"][aria-pressed="true"]')?.dataset.value || 'maintain',
            age: value('age'),
            height: value('height'),
            weight: value('weight'),
            target_weight: value('target_weight'),
            activity: value('activity'),
            manual: {
                calories: value('manual_calories'),
                protein: value('manual_protein'),
                fat: value('manual_fat'),
                carbs: value('manual_carbs'),
            },
        };
    },

    getFormulaTargets(form) {
        return Utils.calculateKBZhU({
            weight: form.weight,
            height: form.height,
            age: form.age,
            gender: form.gender,
            activity: form.activity,
            goal: form.goal,
            target_weight_kg: form.target_weight,
        });
    },

    getManualTargets(form) {
        const parse = (raw) => {
            if (String(raw).trim() === '') return null;
            const value = Number(raw);
            return Number.isFinite(value) ? value : null;
        };

        const calories = parse(form.manual.calories);
        const protein = parse(form.manual.protein);
        const fat = parse(form.manual.fat);
        const carbs = parse(form.manual.carbs);
        if ([calories, protein, fat, carbs].some((value) => value === null)) return null;

        // Whole calories keep the ring and the card consistent; the macros can
        // stay fractional because labels print grams with one decimal.
        const roundedCalories = Math.round(calories);
        const inRange = (value, [min, max]) => value >= min && value <= max;
        if (!inRange(roundedCalories, MANUAL_LIMITS.calories)) return null;
        if (!inRange(protein, MANUAL_LIMITS.protein)) return null;
        if (!inRange(fat, MANUAL_LIMITS.fat)) return null;
        if (!inRange(carbs, MANUAL_LIMITS.carbs)) return null;

        return {
            calories: roundedCalories,
            protein_g: protein,
            fat_g: fat,
            carbs_g: carbs,
        };
    },

    primeManualTargetFields() {
        const state = this._anthroState;
        if (!state) return;

        const form = this.readAnthropometricsForm(state.modalEl);
        if (form.mode !== 'manual') return;

        // Only fill blanks: a user who already typed a number keeps it.
        const formula = this.getFormulaTargets(form);
        if (!formula) return;

        const pairs = [
            ['manual_calories', formula.calories],
            ['manual_protein', formula.protein_g],
            ['manual_fat', formula.fat_g],
            ['manual_carbs', formula.carbs_g],
        ];
        pairs.forEach(([field, value]) => {
            const input = state.modalEl.querySelector(`[data-field="${field}"]`);
            if (input && String(input.value).trim() === '') {
                input.value = value;
            }
        });
    },

    updateAnthropometricsPreview() {
        const state = this._anthroState;
        if (!state) return;

        const form = this.readAnthropometricsForm(state.modalEl);
        const manual = form.mode === 'manual';

        // Toggle with inline display as well as the class: the sheet is built
        // with Tailwind utilities, and display must not depend on which of
        // `.flex` / `.hidden` the runtime stylesheet happens to emit last.
        const formulaFields = state.modalEl.querySelector('#anthro-formula-fields');
        const manualFields = state.modalEl.querySelector('#anthro-manual-fields');
        if (formulaFields) {
            formulaFields.classList.toggle('hidden', manual);
            formulaFields.style.display = manual ? 'none' : 'flex';
        }
        if (manualFields) {
            manualFields.classList.toggle('hidden', !manual);
            manualFields.style.display = manual ? 'flex' : 'none';
        }

        const formulaTargets = this.getFormulaTargets(form);
        const manualTargets = manual ? this.getManualTargets(form) : null;
        const targets = manual ? manualTargets : formulaTargets;

        const preview = state.modalEl.querySelector('#anthro-preview');
        if (preview) {
            preview.innerHTML = renderTargetPreview(targets, { manual });
        }

        const label = state.modalEl.querySelector('#anthro-submit-label');
        if (label) {
            label.textContent = manual ? 'Сохранить норму' : 'Сохранить и пересчитать';
        }

        // The save button stays disabled until the active mode has enough valid
        // input, so an incomplete form can never reach the API.
        const submit = state.modalEl.querySelector('#anthro-submit');
        if (submit) {
            submit.disabled = !targets;
        }
    },

    async saveAnthropometrics() {
        const state = this._anthroState;
        if (!state) return;

        const form = this.readAnthropometricsForm(state.modalEl);
        const manual = form.mode === 'manual';
        const formulaTargets = this.getFormulaTargets(form);
        const manualTargets = manual ? this.getManualTargets(form) : null;

        if (manual && !manualTargets) {
            this.app.showToast('Укажите калории, белки, жиры и углеводы', 'error');
            return;
        }
        if (!manual && !formulaTargets) {
            this.app.showToast('Заполните пол, возраст, рост и вес', 'error');
            return;
        }

        const payload = {
            activity_level: form.activity || 'moderate',
            goal: form.goal,
            manual_targets: manual,
        };

        if (manual) {
            payload.target_calories = manualTargets.calories;
            payload.target_protein_g = manualTargets.protein_g;
            payload.target_fat_g = manualTargets.fat_g;
            payload.target_carbs_g = manualTargets.carbs_g;
        }

        // Body metrics are optional in manual mode: a user who only knows their
        // targets should not be forced to fill the formula. When the four are
        // present (pre-filled for returning users) they are saved as usual.
        if (!manual || formulaTargets) {
            payload.gender = form.gender;
            payload.age = parseInt(form.age, 10);
            payload.height_cm = parseFloat(form.height);
            payload.weight_kg = parseFloat(form.weight);
            const now = new Date();
            payload.measured_on = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
            payload.tz_offset = now.getTimezoneOffset();
            const targetWeight = parseFloat(form.target_weight);
            payload.target_weight_kg = Number.isFinite(targetWeight) ? targetWeight : null;
        }

        const submit = state.modalEl.querySelector('#anthro-submit');
        if (submit) submit.disabled = true;

        try {
            const saved = await API.patch('/users/me/anthropometrics', payload, this.app.state.tokens.access);
            if (saved?.user) {
                this.user = saved.user;
                this.app.state.user = saved.user;
                this.app.saveTokens?.();
            }

            this.closeAnthropometricsModal();
            this.app.showToast(
                manual ? 'Своя норма КБЖУ сохранена' : 'Целевая норма КБЖУ обновлена',
                'success'
            );
            await this.render(this.app.elements.pageContent, this.app);
        } catch (error) {
            console.error('[Profile] Save anthropometrics error:', error);
            this.app.showToast(
                error?.data?.detail?.detail || error?.data?.detail || error?.message || 'Не удалось сохранить антропометрию',
                'error'
            );
            // Re-enable the button so the user can retry without reopening.
            const retry = this._anthroState?.modalEl.querySelector('#anthro-submit');
            if (retry) retry.disabled = false;
        }
    },

};
