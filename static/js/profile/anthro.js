/**
 * Anthropometrics modal: opening it, reading the form back, the live target
 * preview and the save.
 *
 * Methods are mixed into the `Profile` singleton, so `this._anthroState`,
 * `this.user` and `this.render` resolve exactly as before.
 */
import { API } from '../api.js';
import { Components } from '../components.js';
import { Utils } from '../utils.js';
import { renderTargetPreview } from './helpers.js';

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
            const chip = e.target.closest('[data-action="set-anthro-gender"], [data-action="set-anthro-goal"]');
            if (!chip || !modalEl.contains(chip)) return;
            const group = chip.getAttribute('data-action') === 'set-anthro-gender'
                ? 'set-anthro-gender'
                : 'set-anthro-goal';
            modalEl.querySelectorAll(`[data-action="${group}"]`).forEach((other) => {
                other.setAttribute('aria-pressed', String(other === chip));
            });
            this.updateAnthropometricsPreview();
        });

        modalEl.querySelector('#anthro-submit')?.addEventListener('click', () => {
            this.saveAnthropometrics();
        });
    },

    readAnthropometricsForm(modalEl) {
        const value = (name) => modalEl.querySelector(`[data-field="${name}"]`)?.value ?? '';
        return {
            gender: modalEl.querySelector('[data-action="set-anthro-gender"][aria-pressed="true"]')?.dataset.value || 'male',
            goal: modalEl.querySelector('[data-action="set-anthro-goal"][aria-pressed="true"]')?.dataset.value || 'maintain',
            age: value('age'),
            height: value('height'),
            weight: value('weight'),
            target_weight: value('target_weight'),
            activity: value('activity'),
        };
    },

    getAnthropometricsTargets(modalEl) {
        const form = this.readAnthropometricsForm(modalEl);
        return {
            form,
            targets: Utils.calculateKBZhU({
                weight: form.weight,
                height: form.height,
                age: form.age,
                gender: form.gender,
                activity: form.activity,
                goal: form.goal,
            }),
        };
    },

    updateAnthropometricsPreview() {
        const state = this._anthroState;
        if (!state) return;

        const { targets } = this.getAnthropometricsTargets(state.modalEl);
        const preview = state.modalEl.querySelector('#anthro-preview');
        if (preview) {
            preview.innerHTML = renderTargetPreview(targets);
        }
        // The save button stays disabled until the formula has all four inputs,
        // so an incomplete form can never reach the API.
        const submit = state.modalEl.querySelector('#anthro-submit');
        if (submit) {
            submit.disabled = !targets;
        }
    },

    async saveAnthropometrics() {
        const state = this._anthroState;
        if (!state) return;

        const { form, targets } = this.getAnthropometricsTargets(state.modalEl);
        if (!targets) {
            this.app.showToast('Заполните пол, возраст, рост и вес', 'error');
            return;
        }

        const targetWeight = parseFloat(form.target_weight);
        const submit = state.modalEl.querySelector('#anthro-submit');
        if (submit) submit.disabled = true;

        try {
            await API.patch('/users/me/anthropometrics', {
                gender: form.gender,
                age: parseInt(form.age, 10),
                height_cm: parseFloat(form.height),
                weight_kg: parseFloat(form.weight),
                activity_level: form.activity,
                goal: form.goal,
                target_weight_kg: Number.isFinite(targetWeight) ? targetWeight : null,
            }, this.app.state.tokens.access);

            this.closeAnthropometricsModal();
            this.app.showToast('Целевая норма КБЖУ обновлена', 'success');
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
